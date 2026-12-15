import { randomUUID } from "node:crypto";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as schema from "../../db/schema";
import { hashPayload } from "../../security/payload-hash";
import type { TRPCContext } from "../../trpc/context";
import { approvalRouter } from "../../trpc/routers/approval";
import { createDryRunApprovalBoundary, DryRunApprovalConflict } from "./dry-run-approval";

// Vitest does not load Next's @ alias; point those imports to the unchanged
// production modules, without replacing their behavior.
vi.mock("@/server/db/schema", () => import("../../db/schema"));
vi.mock("@/server/outreach/pilot", () => import("../../outreach/pilot"));
vi.mock("@/server/security/payload-hash", () => import("../../security/payload-hash"));

const checkpointSchema = "karera_persisted_approval_test";
const enabled = process.env.KARERA_RUN_CHECKPOINT_TEST === "1";
const fixtureAction = "application.rehearse.persisted-approval/v1";
const canary = "synthetic-form-answer@example.invalid";
const payload = { application: { answer: canary } };

describe.skipIf(!enabled)("persisted application approval to internal dry-run rehearsal", () => {
  const owner = randomUUID();
  const peer = randomUUID();
  const now = () => new Date();
  let url: string;
  let pool: Pool;
  let ownerDb: TRPCContext["db"];
  const openedSavers: { pool: Pool; saver: PostgresSaver }[] = [];
  const cleanupThreads: string[] = [];

  const openSaver = () => {
    const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 2_000 });
    const saver = new PostgresSaver(pool, undefined, { schema: checkpointSchema });
    openedSavers.push({ pool, saver });
    return { pool, saver };
  };

  beforeAll(async () => {
    const connection = new URL(process.env.DATABASE_URL ?? "");
    const disposableName = connection.pathname === "/karera_test" ||
      (process.env.CI === "true" && connection.pathname === "/karera");
    if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1" || !disposableName ||
        !["127.0.0.1", "localhost", "[::1]"].includes(connection.hostname)) {
      throw new Error("Use a migrated disposable loopback database for the approval rehearsal.");
    }
    url = connection.href;
    pool = new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 2_000 });
    ownerDb = drizzle({ client: pool, schema });
    // Use a separate disposable schema so parallel Vitest files do not race migrations.
    await openSaver().saver.setup();
    for (const id of [owner, peer]) {
      await pool.query('insert into "user" (id, name, email) values ($1, $2, $3)',
        [id, "Synthetic QA", id + "@example.invalid"]);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      const active = openedSavers.find(({ pool }) => !pool.ending);
      if (active) for (const thread of cleanupThreads) await active.saver.deleteThread(thread);
      await pool.query("delete from audit_events where user_id = any($1::text[])", [[owner, peer]]);
      await pool.query('delete from "user" where id = any($1::text[])', [[owner, peer]]);
    } finally {
      for (const { pool } of openedSavers) if (!pool.ending) await pool.end();
      await pool.end();
    }
  });

  async function seed() {
    const reviewId: string = randomUUID();
    const workflowId = randomUUID();
    const expiresAt = new Date(now().getTime() + 600_000);
    await ownerDb.insert(schema.workflows).values({
      id: workflowId, userId: owner, type: "application", status: "waiting_approval",
      state: { kind: fixtureAction }, version: 1,
    });
    await ownerDb.insert(schema.approvals).values({
      id: reviewId, workflowId, userId: owner, actionType: fixtureAction,
      status: "pending", payload, payloadHash: hashPayload(payload), expiresAt,
    });
    return {
      workflowId,
      intent: { action: "application" as const, reviewId, revision: 1,
        payloadHash: hashPayload(payload), expiresAt: expiresAt.toISOString() },
    };
  }

  function caller(userId: string | null) {
    // Session identity is injected, not taken from decision input. HTTP/Better
    // Auth itself is covered by the separate signed-in smoke.
    const session = userId ? { user: { id: userId } } as NonNullable<TRPCContext["session"]> : null;
    return approvalRouter.createCaller({ db: ownerDb, session, requestId: "approval-rehearsal-fixture" });
  }

  type Review = Awaited<ReturnType<typeof seed>>;
  type Choice = "approve" | "reject";

  function runner(saver: PostgresSaver, { workflowId, intent }: Review, expected?: Choice, clock = now) {
    return createDryRunApprovalBoundary({
      checkpointer: saver, now: clock,
      async withOwnedLock(actor, _id, work) {
        return ownerDb.transaction(async (tx) => {
          // Same workflow-before-approval lock order as the application router.
          const [workflow] = await tx.select().from(schema.workflows).where(and(
            eq(schema.workflows.id, workflowId), eq(schema.workflows.userId, actor),
          )).for("update");
          const [review] = await tx.select().from(schema.approvals).where(and(
            eq(schema.approvals.id, intent.reviewId), eq(schema.approvals.workflowId, workflowId),
            eq(schema.approvals.userId, actor),
          )).for("update");
          return work(async () => {
            if (!expected || !workflow || workflow.type !== "application" || workflow.status !== "waiting_approval" ||
              workflow.state.kind !== fixtureAction || !review || review.actionType !== fixtureAction ||
              review.status !== (expected === "approve" ? "approved" : "rejected") ||
              review.decisionPayload?.decision !== expected || !review.decidedAt || !review.expiresAt ||
              hashPayload(review.payload) !== review.payloadHash) return null;
            return { action: "application", reviewId: intent.reviewId, revision: workflow.version,
              payloadHash: review.payloadHash, expiresAt: review.expiresAt.toISOString() };
          });
        });
      },
    });
  }

  async function pause(review: Review, saver: PostgresSaver) {
    const pending = await runner(saver, review).start(owner, review.intent);
    if (pending.state !== "pending") throw new Error("Expected interrupt before an application decision");
    cleanupThreads.push(hashPayload(["dry-run-approval/v1", owner, pending.approvalId]));
    return pending;
  }

  type Pending = Awaited<ReturnType<typeof pause>>;

  const decide = (review: Review, decision: Choice | "edit", editedPayload?: Record<string, unknown>) =>
    caller(owner).decide({ approvalId: review.intent.reviewId, decision, expectedPayloadHash: review.intent.payloadHash, editedPayload });

  async function rehearse(
    saver: PostgresSaver, review: Review, pause: Pending, actor: string, expected: Choice,
    fakeEffect: (ref: { approvalId: string; reviewId: string }) => void, expectedPayloadHash = review.intent.payloadHash, clock = now,
  ) {
    const result = await runner(saver, review, expected, clock).decide(actor, pause.approvalId, {
      decision: expected, expectedProposalHash: pause.proposal.proposalHash, expectedPayloadHash,
    });
    // Test-only sink; no dispatch permission is returned by the real boundary.
    if (result.state === "resolved" && result.result.decision === "approve") {
      fakeEffect({ approvalId: pause.approvalId, reviewId: review.intent.reviewId });
    }
    return result;
  }

  it("waits for an owner decision through the real router and admits one fake rehearsal after restart", async () => {
    const review = await seed();
    const initial = openSaver();
    const pauseView = await pause(review, initial.saver);
    await initial.pool.end();
    const one = openSaver().saver;
    const two = openSaver().saver;
    const fakeEffect = vi.fn();
    expect(await runner(one, review).get(owner, pauseView.approvalId)).toEqual(pauseView);
    expect(await runner(one, review).get(peer, pauseView.approvalId)).toBeNull();
    expect(JSON.stringify(pauseView)).not.toContain(canary);
    const input = { approvalId: review.intent.reviewId, decision: "approve" as const, expectedPayloadHash: review.intent.payloadHash };
    await expect(caller(null).decide(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(peer).decide(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(rehearse(one, review, pauseView, owner, "approve", fakeEffect)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    expect(fakeEffect).not.toHaveBeenCalled();

    expect(await decide(review, "approve")).toMatchObject({ status: "approved" });
    await expect(rehearse(one, review, pauseView, peer, "approve", fakeEffect)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    await expect(rehearse(one, review, pauseView, owner, "approve", fakeEffect, "0".repeat(64))).rejects.toBeInstanceOf(DryRunApprovalConflict);
    await expect(rehearse(one, review, pauseView, owner, "reject", fakeEffect)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    expect(fakeEffect).not.toHaveBeenCalled();
    const raced = await Promise.allSettled([one, two].map(saver => rehearse(saver, review, pauseView, owner, "approve", fakeEffect)));
    expect(raced.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    for (const outcome of raced) {
      if (outcome.status === "rejected") expect(outcome.reason).toBeInstanceOf(DryRunApprovalConflict);
      else expect(outcome.value).toMatchObject({ state: "resolved", result: { actionsExecuted: 0 } });
    }
    expect(fakeEffect).toHaveBeenCalledExactlyOnceWith({ approvalId: pauseView.approvalId, reviewId: review.intent.reviewId });
    expect(await runner(openSaver().saver, review).get(owner, pauseView.approvalId)).toMatchObject({
      state: "resolved", result: { decision: "approve", kind: "dry-run", actionsExecuted: 0 },
    });
    const { rows } = await pool.query("select event_type from audit_events where workflow_id = $1", [review.workflowId]);
    expect(rows).toEqual([{ event_type: "approval.approved" }]);
  });

  it("cannot reuse an edited review or a changed, cancelled or expired persisted decision", async () => {
    const fakeEffect = vi.fn();
    const saver = openSaver().saver;
    const editedReview = await seed();
    const editedPause = await pause(editedReview, saver);
    const replacementPayload = { application: { answer: "replacement@example.invalid" } };
    const replacement = await decide(editedReview, "edit", replacementPayload);
    expect(replacement).toMatchObject({ status: "edited" });
    await expect(rehearse(saver, editedReview, editedPause, owner, "approve", fakeEffect)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    if (replacement.status !== "edited") throw new Error("Expected a replacement review");
    const newReview = { ...editedReview, intent: { ...editedReview.intent,
      reviewId: replacement.approval.id, payloadHash: hashPayload(replacementPayload) } };
    expect(await decide(newReview, "approve")).toMatchObject({ status: "approved" });
    await expect(rehearse(saver, newReview, editedPause, owner, "approve", fakeEffect)).rejects.toBeInstanceOf(DryRunApprovalConflict);

    for (const change of ["revision", "cancelled", "payload", "expiry"] as const) {
      const review = await seed();
      const paused = await pause(review, saver);
      expect(await decide(review, "approve")).toMatchObject({ status: "approved" });
      if (change === "revision") await pool.query("update workflows set version = version + 1 where id = $1", [review.workflowId]);
      if (change === "cancelled") await pool.query("update workflows set status = 'cancelled' where id = $1", [review.workflowId]);
      if (change === "payload") await pool.query("update approvals set payload = $2 where id = $1",
        [review.intent.reviewId, JSON.stringify(replacementPayload)]);
      const clock = change === "expiry" ? () => new Date(review.intent.expiresAt) : now;
      await expect(rehearse(saver, review, paused, owner, "approve", fakeEffect, review.intent.payloadHash, clock))
        .rejects.toBeInstanceOf(DryRunApprovalConflict);
      expect(await runner(saver, review).get(owner, paused.approvalId)).toEqual(paused);
    }
    expect(fakeEffect).not.toHaveBeenCalled();
  });

  it("rehearses the persisted rejection, never the fake effect", async () => {
    const review = await seed();
    const start = openSaver();
    const paused = await pause(review, start.saver);
    const fakeEffect = vi.fn();
    expect(await decide(review, "reject")).toMatchObject({ status: "rejected" });
    await start.pool.end();
    const restarted = openSaver().saver;
    await expect(rehearse(restarted, review, paused, owner, "approve", fakeEffect)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    expect(await rehearse(restarted, review, paused, owner, "reject", fakeEffect)).toMatchObject({
      state: "resolved", result: { decision: "reject", kind: "dry-run", actionsExecuted: 0 },
    });
    expect(fakeEffect).not.toHaveBeenCalled();
  });
});
