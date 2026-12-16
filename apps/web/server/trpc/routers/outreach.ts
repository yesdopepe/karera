import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import type { TRPCContext } from "../context";
import { protectedProcedure, router } from "../init";
import { approvals, auditEvents, workflows } from "../../db/schema";
import { makePilotReview, pilotAction, pilotInput, type PilotInput } from "../../outreach/pilot";
import { gatherReviewedCompanyPreview, researchInput } from "../../outreach/research";
import { prepareSourceBackedResearch, readResearchReview, researchExtraction, researchReview } from "../../outreach/research-store";
import { hashPayload } from "../../security/payload-hash";

const workflowInput = z.object({ workflowId: z.uuid() }).strict();
const reviewInput = workflowInput.extend({ approvalId: z.uuid(), expectedPayloadHash: z.string().regex(/^[0-9a-f]{64}$/) });
// Keep pilotAction: even older generic approval endpoints must reject these
// decisions. Their outreach reader joins on approvalId and their mutation
// decoder checks pilot: true, so change both for evidence-bound reviews.
const researchPilot = "research-v1";
function reviewState(approval: Approval) {
  return approval.payload.capture
    ? { pilot: researchPilot, researchApprovalId: approval.id }
    : { pilot: true, approvalId: approval.id };
}
const receiptSchema = z.object({
  id: z.uuid(),
  kind: z.literal("dry-run"),
  recordedAt: z.iso.datetime(),
  emailsSent: z.literal(0),
});
const savedReceipt = z.object({ receipt: receiptSchema });
type Transaction = Parameters<Parameters<TRPCContext["db"]["transaction"]>[0]>[0];
type Workflow = typeof workflows.$inferSelect;
type Approval = typeof approvals.$inferSelect;
type Review = NonNullable<ReturnType<typeof makePilotReview>> & {
  capture?: NonNullable<Awaited<ReturnType<typeof researchReview>>>["capture"];
};

async function checkedCapture(tx: Transaction, input: PilotInput, snapshotId: string) {
  const review = await researchReview(tx, input, snapshotId);
  if (!review) throw new TRPCError({ code: "PRECONDITION_FAILED",
    message: "The saved evidence does not support this draft. Check official sources again." });
  return review;
}

async function revalidateCapture(tx: Transaction, review: Review, payloadHash: string) {
  if (!review.capture) return;
  const restored = await checkedCapture(tx, review.input, review.capture.snapshotId);
  if (hashPayload(restored) !== payloadHash) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The cited evidence changed. Check official sources again." });
  }
}

function checkedReview(input: PilotInput): Review {
  const review = makePilotReview(input);
  if (!review) throw new TRPCError({
    code: "BAD_REQUEST",
    message: "The cited developer documentation supports product facts, not a hiring claim. No change was saved.",
  });
  return review;
}

function notFound(): never {
  throw new TRPCError({ code: "NOT_FOUND", message: "Outreach draft not found" });
}

async function loadCurrent(db: Transaction, workflowId: string, userId: string) {
  const selectWorkflow = db.select().from(workflows).where(and(
    eq(workflows.id, workflowId), eq(workflows.userId, userId), eq(workflows.type, "outreach"),
  ));
  const [workflow] = await selectWorkflow.for("update");
  if (!workflow) return notFound();
  // Read the current pointer after acquiring the lock: a concurrent edit may
  // have replaced the approval while this transaction was waiting.
  return (await currentRow(db, userId, workflowId)) ?? notFound();
}

function view(workflow: Workflow, approval: Approval) {
  const saved = savedReceipt.safeParse(approval.decisionPayload);
  const review = approval.payload as Review;
  return {
    workflowId: workflow.id,
    version: workflow.version,
    status: workflow.status,
    approvalId: approval.id,
    payloadHash: approval.payloadHash,
    review,
    requiresResearch: workflow.status === "waiting_approval" && Boolean(review.capture) &&
      review.capture?.extraction !== researchExtraction,
    receipt: workflow.status === "completed" && approval.status === "approved" && saved.success ? saved.data.receipt : null,
  };
}

function checkVersion(approval: Approval, input: z.infer<typeof reviewInput>) {
  if (approval.id !== input.approvalId || approval.payloadHash !== input.expectedPayloadHash ||
      hashPayload(approval.payload) !== approval.payloadHash) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This draft version changed. Reload before continuing." });
  }
}

function requirePending(workflow: Workflow, approval: Approval) {
  if (workflow.status !== "waiting_approval" || approval.status !== "pending") {
    throw new TRPCError({ code: "CONFLICT", message: "This draft is no longer pending." });
  }
  if (approval.expiresAt && approval.expiresAt <= new Date()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This review expired. Create a new pilot draft." });
  }
}

async function insertReview(tx: Transaction, workflow: Workflow, review: Review, expiresAt?: Date | null) {
  const [approval] = await tx.insert(approvals).values({
    workflowId: workflow.id, userId: workflow.userId, actionType: pilotAction,
    status: "pending", payload: review, payloadHash: hashPayload(review),
    expiresAt: expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000),
  }).returning();
  if (!approval) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  return approval;
}

async function currentRows(db: TRPCContext["db"] | Transaction, userId: string, workflowId?: string, eligible?: SQL, limit = 1) {
  // Match the exact pointer shape to the payload, not just either ID.
  // Mixed or unknown versions must not be interpreted as sample drafts.
  const pointer = sql`${workflows.state} = case
    when jsonb_typeof(${approvals.payload}->'capture') = 'object'
      then jsonb_build_object('pilot', ${researchPilot}::text, 'researchApprovalId', ${approvals.id})
    when not (${approvals.payload} ? 'capture')
      then jsonb_build_object('pilot', true, 'approvalId', ${approvals.id})
    end`;
  return db.select({ workflow: workflows, approval: approvals }).from(workflows)
    .innerJoin(approvals, and(
      eq(approvals.workflowId, workflows.id), eq(approvals.userId, userId),
      eq(approvals.actionType, pilotAction), pointer,
    )).where(and(eq(workflows.userId, userId), eq(workflows.type, "outreach"),
      workflowId ? eq(workflows.id, workflowId) : undefined, eligible,
    )).orderBy(desc(workflows.createdAt), desc(workflows.id)).limit(limit);
}

async function currentRow(db: TRPCContext["db"] | Transaction, userId: string, workflowId?: string, eligible?: SQL) {
  const [current] = await currentRows(db, userId, workflowId, eligible);
  return current;
}

async function readCurrent(db: TRPCContext["db"], userId: string, workflowId?: string) {
  const current = await currentRow(db, userId, workflowId);
  if (!current) return null;
  const result = view(current.workflow, current.approval);
  if (result.status !== "waiting_approval" || !result.review.capture || result.requiresResearch) return result;
  // Tell the reviewer up front if the saved claim no longer has the exact
  // evidence it quoted. This advisory read neither refreshes the source nor
  // replaces validation under locks on edit/approval. Receipts are historical.
  const input = pilotInput.safeParse(result.review.input);
  const snapshotId = z.uuid().safeParse(result.review.capture.snapshotId);
  if (!input.success || !snapshotId.success || hashPayload(result.review) !== result.payloadHash) {
    return { ...result, requiresResearch: true };
  }
  const restored = await readResearchReview(db, input.data, snapshotId.data);
  return { ...result, requiresResearch: !restored || hashPayload(restored) !== result.payloadHash };
}

async function createReview(tx: Transaction, userId: string, requestId: string, review: Review) {
  const [workflow] = await tx.insert(workflows).values({ userId, type: "outreach", status: "waiting_approval" }).returning();
  if (!workflow) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  const approval = await insertReview(tx, workflow, review);
  const state = reviewState(approval);
  await tx.update(workflows).set({ state }).where(eq(workflows.id, workflow.id));
  await tx.insert(auditEvents).values({
    userId, workflowId: workflow.id, requestId, eventType: "outreach.review.created",
    outcome: "success", metadata: { approvalId: approval.id },
  });
  return view({ ...workflow, state }, approval);
}

async function reuseOrCreateResearchReview(tx: Transaction, userId: string, requestId: string, review: Review) {
  const digest = hashPayload(review);
  // Lock only preparations of this exact owner and verified review. Use a
  // separate statement for the lookup so READ COMMITTED sees a prior commit
  // after waiting. A lock hash collision delays other work but cannot return
  // it: owner, full digest, exact payload and current pointer all must match.
  const key = hashPayload(["outreach.createFromResearch/v1", userId, digest]);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`);
  const current = await currentRow(tx, userId, undefined, and(
    eq(workflows.status, "waiting_approval"), eq(approvals.status, "pending"),
    gt(approvals.expiresAt, new Date()), eq(approvals.payloadHash, digest), eq(approvals.payload, review),
  ));
  return current ? view(current.workflow, current.approval) : createReview(tx, userId, requestId, review);
}

export const outreachRouter = router({
  research: protectedProcedure.input(researchInput).mutation(({ ctx, input }) =>
    prepareSourceBackedResearch(ctx.db, input),
  ),

  reviewedCompany: protectedProcedure.input(z.object({ id: z.literal("docker-container-tooling") }).strict())
    .mutation(({ input }) => gatherReviewedCompanyPreview(input.id)),

  createFromResearch: protectedProcedure.input(researchInput.extend({ snapshotId: z.uuid() }))
    .mutation(({ ctx, input: { snapshotId, ...topic } }) => ctx.db.transaction(async (tx) =>
      reuseOrCreateResearchReview(tx, ctx.session.user.id, ctx.requestId, await checkedCapture(tx, topic, snapshotId)),
    )),

  get: protectedProcedure.input(workflowInput).query(async ({ ctx, input }) => {
    const current = await readCurrent(ctx.db, ctx.session.user.id, input.workflowId);
    return current ?? notFound();
  }),

  latest: protectedProcedure.query(({ ctx }) => readCurrent(ctx.db, ctx.session.user.id)),

  pending: protectedProcedure.query(async ({ ctx }) => {
    const pageSize = 10;
    const rows = await currentRows(ctx.db, ctx.session.user.id, undefined, and(
      eq(workflows.status, "waiting_approval"), eq(approvals.status, "pending"),
      gt(approvals.expiresAt, new Date()), sql`jsonb_typeof(${approvals.payload}->'capture') = 'object'`,
    ), pageSize + 1);
    // The full draft, recipient, approval token, and source snapshot are only
    // returned by the separate exact review endpoint. No provider is called.
    const items = rows.slice(0, pageSize).flatMap(({ workflow, approval }) => {
      const subject = z.object({ draft: z.object({ subject: z.string().trim().min(1).max(200) }) }).safeParse(approval.payload);
      if (!subject.success || hashPayload(approval.payload) !== approval.payloadHash) return [];
      return [{ workflowId: workflow.id, title: subject.data.draft.subject }];
    });
    return { items, hasMore: rows.length > pageSize };
  }),

  edit: protectedProcedure.input(reviewInput.extend({ draft: pilotInput })).mutation(({ ctx, input }) =>
    ctx.db.transaction(async (tx) => {
      const userId = ctx.session.user.id;
      const { workflow, approval } = await loadCurrent(tx, input.workflowId, userId);
      checkVersion(approval, input);
      requirePending(workflow, approval);
      const current = view(workflow, approval).review;
      await revalidateCapture(tx, current, approval.payloadHash);
      if (current.capture && current.input.claim !== input.draft.claim) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Check official sources again before changing topics." });
      }
      const updatedReview = checkedReview(input.draft);
      const replacement = await insertReview(tx, workflow, current.capture ? {
        ...updatedReview, capture: current.capture,
        draft: { ...updatedReview.draft, claims: current.draft.claims },
      } : updatedReview, approval.expiresAt);
      const now = new Date();
      await tx.update(approvals).set({
        status: "edited", decidedAt: now, updatedAt: now,
        decisionPayload: { decision: "edit", replacementApprovalId: replacement.id },
      }).where(eq(approvals.id, approval.id));
      const state = reviewState(replacement);
      const [updated] = await tx.update(workflows).set({
        state, version: sql`${workflows.version} + 1`, updatedAt: now,
      }).where(eq(workflows.id, workflow.id)).returning();
      if (!updated) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      await tx.insert(auditEvents).values({
        userId, workflowId: workflow.id, requestId: ctx.requestId, eventType: "outreach.review.edited",
        outcome: "success", metadata: { approvalId: approval.id, replacementApprovalId: replacement.id },
      });
      return view(updated, replacement);
    })),

  approve: protectedProcedure.input(reviewInput).mutation(({ ctx, input }) =>
    ctx.db.transaction(async (tx) => {
      const userId = ctx.session.user.id;
      const { workflow, approval } = await loadCurrent(tx, input.workflowId, userId);
      checkVersion(approval, input);
      const previous = view(workflow, approval);
      if (previous.receipt) return previous;
      requirePending(workflow, approval);
      await revalidateCapture(tx, previous.review, approval.payloadHash);
      const now = new Date();
      // One immutable approval row holds one receipt. The workflow lock serializes
      // edits, duplicates and cancellation. No mail transport runs here.
      const receipt = receiptSchema.parse({
        id: approval.id, kind: "dry-run", recordedAt: now.toISOString(), emailsSent: 0,
      });
      const [decided] = await tx.update(approvals).set({
        status: "approved", decidedAt: now, updatedAt: now,
        decisionPayload: { decision: "approve", receipt },
      }).where(eq(approvals.id, approval.id)).returning();
      const [completed] = await tx.update(workflows).set({
        status: "completed", updatedAt: now,
      }).where(eq(workflows.id, workflow.id)).returning();
      if (!decided || !completed) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      await tx.insert(auditEvents).values({
        userId, workflowId: workflow.id, requestId: ctx.requestId, eventType: "outreach.dry_run.recorded",
        outcome: "success", metadata: { approvalId: approval.id, receiptId: receipt.id, emailsSent: 0 },
      });
      return view(completed, decided);
    })),
});

export type PilotView = ReturnType<typeof view>;
