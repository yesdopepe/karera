import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { hashPayload } from "../../security/payload-hash";

describe.skipIf(process.env.KARERA_DISPOSABLE_TEST_DB !== "1")("deciding an approval on PostgreSQL", () => {
  let db: typeof import("../../db/client")["db"];
  let pool: typeof import("../../db/client")["pool"];
  let schema: typeof import("../../db/schema");
  let appRouter: typeof import("./_app")["appRouter"];
  const owner = randomUUID();
  const other = randomUUID();

  beforeAll(async () => {
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "4");
    ({ db, pool } = await import("../../db/client"));
    schema = await import("../../db/schema");
    ({ appRouter } = await import("./_app"));
    await db.insert(schema.user).values([owner, other].map((id) => ({ id, name: "Ada Example", email: id + "@example.com" })));
  }, 60_000);
  afterAll(async () => {
    const { eraseUser } = await import("../../account/erase");
    for (const id of [owner, other]) await eraseUser(db, id);
    await pool.end();
    vi.unstubAllEnvs();
  });

  function as(userId: string) {
    const now = new Date();
    return appRouter.createCaller({
      db, requestId: randomUUID(),
      session: {
        user: { id: userId, name: "Ada Example", email: userId + "@example.com", emailVerified: false, image: null, createdAt: now, updatedAt: now },
        session: { id: randomUUID(), userId, token: "test", expiresAt: new Date(now.getTime() + 60_000), createdAt: now, updatedAt: now, ipAddress: null, userAgent: null },
      },
    });
  }
  async function review(expiresAt: Date | null = null) {
    const payload = { title: "Letter to Example Robotics" };
    const [workflow] = await db.insert(schema.workflows).values({ userId: owner, type: "application", status: "waiting_approval" }).returning();
    const [approval] = await db.insert(schema.approvals).values({
      workflowId: workflow!.id, userId: owner, actionType: "application.review", status: "pending", payload, payloadHash: hashPayload(payload), expiresAt,
    }).returning();
    return { workflowId: workflow!.id, approvalId: approval!.id, expectedPayloadHash: approval!.payloadHash };
  }
  const stored = async (id: string) => (await db.select().from(schema.approvals).where(eq(schema.approvals.id, id)))[0]!;
  const events = (workflowId: string) => db.select().from(schema.auditEvents).where(eq(schema.auditEvents.workflowId, workflowId));

  it("replaces an edited text with a new approval, and the old one approves nothing", async () => {
    const { workflowId, ...first } = await review();
    const editedPayload = { title: "Letter to Example Robotics, second version" };
    await as(owner).approval.decide({ ...first, decision: "edit", editedPayload });
    const pending = (await as(owner).approval.pending()).filter((row) => row.workflowId === workflowId);
    expect(pending).toMatchObject([{ status: "pending", payload: editedPayload, payloadHash: hashPayload(editedPayload) }]);
    await expect(as(owner).approval.decide({ ...first, decision: "approve" })).rejects.toMatchObject({ code: "CONFLICT" });
    // The new text needs its own hash. The hash of the old text is not enough.
    await expect(as(owner).approval.decide({ approvalId: pending[0]!.id, expectedPayloadHash: first.expectedPayloadHash, decision: "approve" }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await stored(pending[0]!.id)).status).toBe("pending");
  });

  it("takes one decision when two arrive together, and records it once", async () => {
    const { workflowId, ...decision } = await review();
    const outcomes = await Promise.allSettled([1, 2].map(() => as(owner).approval.decide({ ...decision, decision: "approve" })));
    expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find((outcome) => outcome.status === "rejected")?.reason).toMatchObject({ code: "CONFLICT" });
    expect((await stored(decision.approvalId)).status).toBe("approved");
    expect(await events(workflowId)).toHaveLength(1);
  });

  it("remembers that an approval ran out", async () => {
    const { approvalId, expectedPayloadHash } = await review(new Date(Date.now() - 1_000));
    await expect(as(owner).approval.decide({ approvalId, expectedPayloadHash, decision: "approve" })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    // The refusal is an error, and what it found out is still saved.
    expect((await stored(approvalId)).status).toBe("expired");
    await expect(as(owner).approval.decide({ approvalId, expectedPayloadHash, decision: "approve" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("refuses a rejected approval and one whose work was cancelled", async () => {
    const { workflowId: _unused, ...rejected } = await review();
    await as(owner).approval.decide({ ...rejected, decision: "reject" });
    expect((await stored(rejected.approvalId)).status).toBe("rejected");
    await expect(as(owner).approval.decide({ ...rejected, decision: "approve" })).rejects.toMatchObject({ code: "CONFLICT" });

    const { workflowId, ...cancelled } = await review();
    await expect(as(other).workflow.cancel({ workflowId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await as(owner).workflow.cancel({ workflowId });
    expect((await as(owner).approval.pending()).some((row) => row.id === cancelled.approvalId)).toBe(false);
    await expect(as(owner).approval.decide({ ...cancelled, decision: "approve" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
