import { describe, expect, it } from "vitest";

import { createCampaign, makeCampaignPreview, transitionCampaign, viewCampaign } from "./campaign";

const owner = "campaign-owner";
const now = new Date("2026-12-06T11:00:00Z");
const sample = {
  recipients: ["sample-1", "sample-3"],
  tone: "concise",
  followUpDays: [3, 8],
};
const record = () => createCampaign(owner, sample, now);
const reference = (campaign: ReturnType<typeof record>) => ({
  reviewId: campaign.review.reviewId,
  expectedPayloadHash: campaign.review.payloadHash,
});

describe("synthetic outreach campaign preview", () => {
  it("uses only fixed test addresses and supports the initial claims with the pilot evidence", () => {
    const preview = makeCampaignPreview(sample);
    expect(preview.drafts.map(({ recipient }) => recipient)).toEqual([
      "campaign-sample-1@example.com", "campaign-sample-3@example.com",
    ]);
    expect(preview.drafts.every(({ claims }) => claims.every(({ evidenceIds }) => evidenceIds.includes(preview.evidence.id)))).toBe(true);
    expect(preview.followUps.map(({ daysAfterInitial, condition }) => [daysAfterInitial, condition])).toEqual([
      [3, "only-if-no-reply"], [8, "only-if-no-reply"],
    ]);
  });

  it.each([
    { recipients: ["person@real-company.com"] },
    { recipients: ["sample-1", "sample-1"] },
    { recipients: [] },
    { tone: "invented" },
    { followUpDays: [8, 3] },
    { followUpDays: [3, 3] },
    { followUpDays: [1] },
    { followUpDays: [31] },
    { followUpDays: [2, 3, 4] },
    { subject: "Unreviewed body injection" },
    { send: true },
  ])("rejects invalid or extra inputs: %j", (variation) => {
    expect(() => makeCampaignPreview({ ...sample, ...variation })).toThrow();
  });

  it("can run initial-only with no estimated follow-ups", () => {
    expect(makeCampaignPreview({ ...sample, followUpDays: [] }).followUps).toEqual([]);
  });
});

describe("campaign review and shadow receipt", () => {
  it("requires an owned current review, not an arbitrary mailbox or caller-provided time", () => {
    const initial = record();
    expect(() => viewCampaign(initial, "other")).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    expect(() => transitionCampaign(initial, "other", { type: "approve", ...reference(initial) }))
      .toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    expect(() => transitionCampaign(initial, owner, {
      type: "approve", ...reference(initial), now: now.toISOString(),
    })).toThrow();
  });

  it("invalidates the old review and binds the replacement's draft and follow-up days", () => {
    const initial = record();
    const { record: replacement } = transitionCampaign(initial, owner, {
      type: "edit", ...reference(initial), next: { ...sample, tone: "warm", followUpDays: [4] },
    }, now);
    expect(replacement.review.version).toBe(2);
    expect(replacement.review.status).toBe("pending");
    expect(replacement.review.receipt).toBeNull();
    expect(replacement.review.reviewId).not.toBe(initial.review.reviewId);
    expect(replacement.review.payloadHash).not.toBe(initial.review.payloadHash);
    expect(replacement.review.preview.followUps[0].daysAfterInitial).toBe(4);
    expect(() => transitionCampaign(replacement, owner, { type: "approve", ...reference(initial) }, now))
      .toThrow(expect.objectContaining({ code: "PRECONDITION_FAILED" }));
    expect(transitionCampaign(replacement, owner, { type: "approve", ...reference(replacement) }, now)
      .record.review.receipt?.hypotheticalFollowUps).toBe(2);
  });

  it("creates a shadow receipt once and returns the same persisted receipt on an exact retry", () => {
    const initial = record();
    const command = { type: "approve", ...reference(initial) };
    const first = transitionCampaign(initial, owner, command, now);
    expect(first.changed).toBe(true);
    expect(first.record.review.receipt).toEqual({
      id: initial.review.reviewId, kind: "campaign-dry-run", recordedAt: now.toISOString(),
      emailsSent: 0, scheduledJobs: 0, simulatedInitialMessages: 2, hypotheticalFollowUps: 4,
    });
    const replay = transitionCampaign(first.record, owner, command, new Date("2026-12-07T12:00:00Z"));
    expect(replay).toEqual({ record: first.record, changed: false });
  });

  it("fails closed when a stored draft or follow-up plan no longer matches its hash", () => {
    const initial = record();
    const altered = {
      ...initial,
      review: { ...initial.review, preview: makeCampaignPreview({ ...sample, followUpDays: [] }) },
    };
    expect(() => transitionCampaign(altered, owner, { type: "approve", ...reference(initial) }, now))
      .toThrow(expect.objectContaining({ code: "PRECONDITION_FAILED" }));
  });

  it.each(["cancel", "reject"] as const)("blocks approval after %s", (type) => {
    const initial = record();
    const closed = transitionCampaign(initial, owner, { type, ...reference(initial) }, now).record;
    expect(closed.review.receipt).toBeNull();
    expect(() => transitionCampaign(closed, owner, { type: "approve", ...reference(initial) }, now))
      .toThrow(expect.objectContaining({ code: "CONFLICT" }));
  });

  it("records expiry at the boundary without approving or extending the review", () => {
    const initial = record();
    const expiry = new Date(initial.review.expiresAt);
    const late = transitionCampaign(initial, owner, { type: "approve", ...reference(initial) }, expiry);
    expect(late).toMatchObject({ changed: true, record: { review: { status: "expired", receipt: null } } });
    const edited = transitionCampaign(initial, owner, {
      type: "edit", ...reference(initial), next: sample,
    }, new Date(expiry.getTime() - 1)).record;
    expect(edited.review.expiresAt).toBe(initial.review.expiresAt);
    expect(transitionCampaign(edited, owner, { type: "approve", ...reference(edited) }, expiry)
      .record.review.status).toBe("expired");
  });
});
