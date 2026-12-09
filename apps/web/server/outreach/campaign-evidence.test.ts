import { describe, expect, it } from "vitest";
import { campaignInput, createCampaign, makeCampaignPreview, transitionCampaign } from "./campaign";
import { pilotSource, themeSource } from "./pilot";

const sample = { recipients: ["sample-1", "sample-2"], tone: "concise", followUpDays: [3] };

describe("curated campaign evidence", () => {
  it("keeps the legacy default preview identical and scopes new claims to the selected source", () => {
    const fallback = makeCampaignPreview(sample);
    expect(fallback).toEqual(makeCampaignPreview({ ...sample, topic: "documented-api" }));
    expect(fallback.evidence).toEqual(pilotSource);

    const themed = makeCampaignPreview({ ...sample, topic: "documented-theme" });
    expect(themed.evidence).toEqual(themeSource);
    for (const draft of themed.drafts) {
      expect(draft.recipient).toMatch(/^campaign-sample-[12]@example\.com$/);
      expect(draft.claims).toHaveLength(1);
      expect(draft.claims[0].evidenceIds).toEqual([themeSource.id]);
      expect(draft.body).toContain(draft.claims[0].text);
      expect(draft.body).not.toContain("GraphQL");
    }
    expect(campaignInput.safeParse({ ...sample, topic: "hiring-claim" }).success).toBe(false);
    expect(campaignInput.safeParse({ ...sample, evidence: { url: "https://example.com" } }).success).toBe(false);
  });

  it("changing topic requires a fresh approval and still records zero external work", () => {
    const time = new Date("2026-12-06T00:00:00Z");
    const initial = createCampaign("owner", sample, time);
    const old = { reviewId: initial.review.reviewId, expectedPayloadHash: initial.review.payloadHash };
    const edited = transitionCampaign(initial, "owner", {
      type: "edit", ...old, next: { ...sample, topic: "documented-theme" },
    }, time).record;
    expect(edited.review.payloadHash).not.toBe(old.expectedPayloadHash);
    expect(() => transitionCampaign(edited, "owner", { type: "approve", ...old }, time)).toThrow(/version changed/i);
    const approved = transitionCampaign(edited, "owner", {
      type: "approve", reviewId: edited.review.reviewId, expectedPayloadHash: edited.review.payloadHash,
    }, time).record;
    expect(approved.review.receipt).toMatchObject({ emailsSent: 0, scheduledJobs: 0 });
  });
});
