import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../db/client";
import { approvals, workflows } from "../db/schema";
import { gmailTestPayloadHash, type GmailTestOutcome } from "./gmail-test-client";
import { gmailControlledPurpose } from "./approval-purpose";

export { gmailControlledPurpose } from "./approval-purpose";
export const dispatchFixtureKind = "internal-gmail-dispatch-fixture/v1";
export const fixtureSender = "controlled-sender@example.invalid";
export const fixtureRecipient = "controlled-recipient@example.invalid";
const dayMs = 86_400_000;
const payloadHash = z.string().regex(/^[a-f0-9]{64}$/);
// An approval row proves what was approved, not that this worker is enabled or
// that it may hand off arbitrary addresses. This fixture accepts one fixed pair
// of non-deliverable mailboxes only, regardless of approval contents.
const fixturePolicySchema = z.object({
  mode: z.literal("synthetic-only"),
  ownerId: z.string().min(1).max(128),
  sender: z.literal(fixtureSender),
  recipient: z.literal(fixtureRecipient),
}).strict();
const referenceSchema = z.object({
  ownerId: z.string().min(1).max(128),
  workflowId: z.uuid(),
  approvalId: z.uuid(),
  payloadHash,
}).strict();

const knownReceipt = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("accepted"), providerMessageId: z.string().regex(/^[a-zA-Z0-9_-]{1,512}$/) }),
  z.object({ outcome: z.literal("rejected"), reason: z.enum(["unauthorized", "permission-denied", "invalid-message"]) }),
  z.object({ outcome: z.literal("unknown"), reason: z.enum(["timeout", "transport-failure", "unconfirmed-response"]) }),
]);
type Receipt = z.infer<typeof knownReceipt>;
const decisionSchema = z.object({
  decision: z.literal("approve"),
  purpose: z.literal(gmailControlledPurpose),
  dispatch: z.object({
    token: z.uuid(), payloadHash, claimedAt: z.iso.datetime(), receipt: knownReceipt.nullable(),
  }).strict().optional(),
}).strict();

type DispatchOutcome = Receipt
  | { outcome: "blocked"; reason: "fixture-disabled" | "fixture-owner" | "fixture-mailbox" | "invalid-reference" | "not-found" | "invalid-approval" | "cancelled-before-claim" }
  | { outcome: "unknown"; reason: "claimed-no-receipt" | "receipt-unconfirmed" };
type Attempt = {
  approval: { purpose: typeof gmailControlledPurpose; approvalId: string; ownerId: string; approvedAt: string; expiresAt: string; payloadHash: string };
  payload: Record<string, unknown>;
};

export type FixtureDispatch = (attempt: Attempt) => Promise<GmailTestOutcome>;

const outstanding = { outcome: "unknown", reason: "claimed-no-receipt" } as const;
const uncertain = { outcome: "unknown", reason: "receipt-unconfirmed" } as const;
const invalidApproval = { outcome: "blocked", reason: "invalid-approval" } as const;

function safeHash(value: unknown) {
  try { return gmailTestPayloadHash(value); } catch { return null; }
}

/**
 * Internal fixture seam only. Not a public approval route, queue consumer, or
 * real Gmail integration. A fixture decision is a separate server-seeded
 * approval, not generic approval, sample draft approval, or dry-run consent.
 */
export function createFixtureDispatchClaim(database: Database, fakeDispatch: FixtureDispatch, options: {
  policy?: unknown;
  clock?: () => Date;
} = {}) {
  const policy = fixturePolicySchema.safeParse(options.policy);
  const clock = options.clock ?? (() => new Date());

  return async (input: unknown): Promise<DispatchOutcome> => {
    if (!policy.success) return { outcome: "blocked", reason: "fixture-disabled" };
    const parsed = referenceSchema.safeParse(input);
    if (!parsed.success) return { outcome: "blocked", reason: "invalid-reference" };
    const ref = parsed.data;
    if (ref.ownerId !== policy.data.ownerId) return { outcome: "blocked", reason: "fixture-owner" };
    const fixtureApproval = and(
      eq(approvals.id, ref.approvalId), eq(approvals.userId, ref.ownerId),
      eq(approvals.workflowId, ref.workflowId), eq(approvals.actionType, gmailControlledPurpose),
    );

    const reserved = await database.transaction(async (tx) => {
      // Same lock ordering as a workflow decision: parent workflow before
      // approval. Cancellation before the claim blocks the call.
      const [workflow] = await tx.select().from(workflows).where(and(
        eq(workflows.id, ref.workflowId), eq(workflows.userId, ref.ownerId), eq(workflows.type, "outreach"),
      )).for("update");
      if (!workflow || workflow.state.kind !== dispatchFixtureKind || workflow.state.approvalId !== ref.approvalId) {
        return { result: { outcome: "blocked", reason: "not-found" } as const };
      }

      const [approval] = await tx.select().from(approvals).where(fixtureApproval).for("update");
      const decision = decisionSchema.safeParse(approval?.decisionPayload);
      if (approval?.status !== "approved" || !decision.success || approval.payloadHash !== ref.payloadHash ||
          ref.payloadHash !== safeHash(approval.payload) || !approval.decidedAt || !approval.expiresAt) {
        return { result: invalidApproval };
      }
      if (approval.payload.from !== policy.data.sender || approval.payload.to !== policy.data.recipient) {
        return { result: { outcome: "blocked", reason: "fixture-mailbox" } as const };
      }
      // After the point of no return, cancellation or expiry cannot erase a
      // claim, imply no send, or permit a replacement attempt.
      if (decision.data.dispatch) {
        if (decision.data.dispatch.payloadHash !== ref.payloadHash) return { result: invalidApproval };
        return { result: decision.data.dispatch.receipt ?? outstanding };
      }
      if (workflow.status === "cancelled") {
        return { result: { outcome: "blocked", reason: "cancelled-before-claim" } as const };
      }
      if (workflow.status !== "waiting_approval") return { result: invalidApproval };

      const now = clock();
      const approvedAt = approval.decidedAt.getTime();
      const expiresAt = approval.expiresAt.getTime();
      if (!Number.isFinite(now.getTime()) || !Number.isFinite(approvedAt) || !Number.isFinite(expiresAt) ||
          approvedAt > now.getTime() || expiresAt <= now.getTime() || expiresAt - approvedAt > dayMs) {
        return { result: invalidApproval };
      }
      const dispatch = { token: randomUUID(), payloadHash: ref.payloadHash, claimedAt: now.toISOString(), receipt: null };
      await tx.update(approvals).set({ decisionPayload: { ...decision.data, dispatch }, updatedAt: now }).where(fixtureApproval);
      return {
        dispatch,
        attempt: {
          approval: { purpose: gmailControlledPurpose, approvalId: ref.approvalId, ownerId: ref.ownerId,
            approvedAt: approval.decidedAt.toISOString(), expiresAt: approval.expiresAt.toISOString(),
            payloadHash: ref.payloadHash },
          payload: approval.payload,
        } satisfies Attempt,
      };
    });
    if ("result" in reserved && reserved.result) return reserved.result;
    if (!("attempt" in reserved) || !reserved.attempt) return uncertain;

    // Never call provider within the transaction or before its COMMIT. A
    // crash between COMMIT and invocation leaves an unresolved claim.
    let reply: unknown;
    try { reply = await fakeDispatch(reserved.attempt); }
    catch { reply = { outcome: "unknown", reason: "transport-failure" }; }
    const filtered = knownReceipt.safeParse(reply);
    const receipt: Receipt = filtered.success ? filtered.data : { outcome: "unknown", reason: "unconfirmed-response" };
    try {
      const [updated] = await database.update(approvals).set({
        decisionPayload: { decision: "approve", purpose: gmailControlledPurpose,
          dispatch: { ...reserved.dispatch, receipt } },
        updatedAt: clock(),
      }).where(and(fixtureApproval, eq(approvals.status, "approved"), eq(approvals.payloadHash, ref.payloadHash),
        // A stale worker cannot overwrite any replacement or terminal receipt.
        eq(approvals.decisionPayload, { decision: "approve", purpose: gmailControlledPurpose, dispatch: reserved.dispatch }),
      )).returning({ id: approvals.id });
      return updated ? receipt : uncertain;
    } catch {
      // Provider response alone does not prove the ledger committed. Do not
      // reattempt when recording fails, including a lost COMMIT response.
      return uncertain;
    }
  };
}
