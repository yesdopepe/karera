import { randomUUID } from "node:crypto";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it, vi } from "vitest";

import { hashPayload } from "../../security/payload-hash";
import { createDryRunApprovalBoundary, DryRunApprovalConflict } from "./dry-run-approval";

function fixture() {
  let now = new Date("2030-01-01T00:00:00.000Z");
  const intent = { action: "application" as const, reviewId: randomUUID(), revision: 1, payloadHash: hashPayload({ fixture: true }),
    expiresAt: "2030-01-01T01:00:00.000Z" };
  const load = vi.fn(async () => ({ ...intent }));
  const boundary = createDryRunApprovalBoundary({
    checkpointer: new MemorySaver(), now: () => now,
    withOwnedLock: async (_owner, _id, work) => work(load),
  });
  const command = { decision: "approve" as const, expectedProposalHash: hashPayload(intent), expectedPayloadHash: intent.payloadHash };
  return { boundary, intent, command, load, expire: () => { now = new Date(intent.expiresAt); } };
}

describe("internal dry-run approval boundary (never dispatches)", () => {
  it("starts pending, prevents peer access, and records only the owner's review decision", async () => {
    const { boundary, intent, command, load } = fixture();
    const pending = await boundary.start("alice", intent);
    expect(pending).toMatchObject({ state: "pending", proposal: { proposalHash: command.expectedProposalHash } });
    expect(await boundary.get("bob", pending.approvalId)).toBeNull();
    await expect(boundary.decide("bob", pending.approvalId, command)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    expect(load).not.toHaveBeenCalled();
    expect(await boundary.decide("alice", pending.approvalId, command)).toEqual({
      state: "resolved", approvalId: pending.approvalId,
      result: { kind: "dry-run", decision: "approve", proposalHash: command.expectedProposalHash, actionsExecuted: 0 },
    });
    await expect(boundary.decide("alice", pending.approvalId, { ...command, decision: "reject" })).rejects.toBeInstanceOf(DryRunApprovalConflict);
  });

  it("does not resume a changed revision or wrong digest and can still be rejected on the right revision", async () => {
    const { boundary, intent, command, load } = fixture();
    const pending = await boundary.start("alice", intent);
    load.mockResolvedValueOnce({ ...intent, revision: 2 });
    await expect(boundary.decide("alice", pending.approvalId, command)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    await expect(boundary.decide("alice", pending.approvalId, { ...command, expectedPayloadHash: "0".repeat(64) })).rejects.toBeInstanceOf(DryRunApprovalConflict);
    expect(await boundary.get("alice", pending.approvalId)).toEqual(pending);
    expect(await boundary.decide("alice", pending.approvalId, { ...command, decision: "reject" })).toMatchObject({
      state: "resolved", result: { decision: "reject", actionsExecuted: 0 },
    });
  });

  it("fails closed on expiry without recovering into an approval", async () => {
    const { boundary, intent, command, expire } = fixture();
    const pending = await boundary.start("alice", intent);
    expire();
    await expect(boundary.decide("alice", pending.approvalId, command)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    await expect(boundary.start("alice", intent)).rejects.toBeInstanceOf(DryRunApprovalConflict);
    expect(await boundary.get("alice", pending.approvalId)).toEqual(pending);
  });
});
