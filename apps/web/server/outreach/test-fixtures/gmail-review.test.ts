import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { fixtureRecipient, fixtureSender } from "../gmail-dispatch-claim";
import { gmailTestPayloadHash } from "../gmail-test-client";
import { decideSyntheticReview, prepareSyntheticReview } from "./gmail-review";

const now = new Date("2026-12-16T00:00:00Z");
const owner = randomUUID();
const content = { subject: "Synthetic review", text: "Synthetic message; never deliver." };

function fixture() {
  const pending = prepareSyntheticReview(owner, content, now);
  const command = { approvalId: pending.approvalId, expectedPayloadHash: pending.payloadHash, decision: "approve" };
  return { pending, command };
}

describe("controlled Gmail approval rehearsal (no mail transport)", () => {
  it("forms a pending immutable review for the fixed synthetic mailbox pair", () => {
    const original = { ...content };
    const pending = prepareSyntheticReview(owner, original, now);
    original.text = "Later edit";
    expect(pending).toMatchObject({
      status: "pending", ownerId: owner, expiresAt: "2026-12-16T00:15:00.000Z",
      payload: { ...content, from: fixtureSender, to: fixtureRecipient },
    });
    expect(pending).not.toHaveProperty("decidedAt");
    expect(Object.isFrozen(pending)).toBe(true);
    expect(Object.isFrozen(pending.payload)).toBe(true);
    expect(pending.payloadHash).toBe(gmailTestPayloadHash(pending.payload));
    expect(() => prepareSyntheticReview(owner, { ...content, to: "other@example.invalid" }, now)).toThrow();
  });

  it("requires the displayed digest, exact review ID and owner, not another review or receipt", () => {
    const { pending, command } = fixture();
    const changed = prepareSyntheticReview(owner, { ...content, text: "Other text" }, now);
    const copied = prepareSyntheticReview(owner, content, now);
    expect(copied.payloadHash).toBe(command.expectedPayloadHash);
    expect(decideSyntheticReview(copied, owner, command, now)).toBeNull();
    expect(decideSyntheticReview(pending, randomUUID(), command, now)).toBeNull();
    expect(decideSyntheticReview(changed, owner, command, now)).toBeNull();
    expect(decideSyntheticReview(pending, owner, { ...command, expectedPayloadHash: changed.payloadHash }, now)).toBeNull();
    expect(decideSyntheticReview(pending, owner, { kind: "dry-run", id: pending.approvalId, emailsSent: 0 }, now)).toBeNull();
    expect(decideSyntheticReview(pending, owner, command, now)).toMatchObject({
      status: "approved", approvalId: pending.approvalId, payload: pending.payload,
      payloadHash: pending.payloadHash, decidedAt: now.toISOString(),
    });
  });

  it("does not form a decision for an expired, unavailable-clock or changed snapshot", () => {
    const { pending, command } = fixture();
    expect(decideSyntheticReview(pending, owner, command, new Date(pending.expiresAt))).toBeNull();
    expect(decideSyntheticReview(pending, owner, command, new Date("invalid"))).toBeNull();
    expect(decideSyntheticReview({ ...pending, expiresAt: "2026-12-16T00:16:00.000Z" }, owner, command, now)).toBeNull();
    expect(decideSyntheticReview(pending, owner, command, new Date(now.getTime() - 1))).toBeNull();
    expect(decideSyntheticReview({ ...pending, payload: { ...pending.payload, text: "Changed after review" } },
      owner, command, now)).toBeNull();
  });

  it("keeps an already decided current snapshot terminal", () => {
    const { pending, command } = fixture();
    const rejected = decideSyntheticReview(pending, owner, { ...command, decision: "reject" }, now);
    expect(rejected).toMatchObject({ status: "rejected", payloadHash: pending.payloadHash });
    if (!rejected) throw new Error("Expected an inert rejection.");
    expect(decideSyntheticReview(rejected, owner, command, now)).toBeNull();
    const approved = decideSyntheticReview(pending, owner, command, now);
    if (!approved) throw new Error("Expected an inert approval.");
    expect(decideSyntheticReview(approved, owner, command, now)).toBeNull();
  });
});
