import { offlinePreflight } from "./preflight";
import { describe, expect, it, vi } from "vitest";
import { createCampaign, transitionCampaign } from "../../apps/web/server/outreach/campaign";
import { makePilotReview, type PilotInput } from "../../apps/web/server/outreach/pilot";
import { ikasGold, sourceLabels } from "./ikas-gold.mjs";
import { scoreOutreach } from "./score.mjs";

const topics = ["documented-api", "documented-theme", "hiring-claim"] as const;
const owner = "offline-q2-check";
const at = new Date("2026-12-09T10:00:00Z");

describe("offline outreach evaluation", () => {
  it("checks the actual pilot against the narrow independent case labels", () => {
    const blockedFetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network in offline evaluation"));
    try {
      for (const tone of ["concise", "warm"] as const) {
        const observations = topics.map((claim: PilotInput["claim"], index) => {
          const id = ikasGold[index].id;
          const review = makePilotReview({ tone, claim });
          if (!review) return { id, status: "blocked" };
          const source = index === 0 ? sourceLabels["api-docs"] : sourceLabels["theme-docs"];
          expect(review.evidence).toMatchObject({ id: source.id, url: source.url });
          expect(review.draft.recipient).toBe("outreach-pilot@example.com");
          // One exact evidence-bearing paragraph; the others are fixed salutations,
          // candidate intent and signature, not extra unscored company claims.
          expect(review.draft.body.split("\n\n")).toEqual([
            tone === "warm" ? "Hi ikas team, I enjoyed reading your developer documentation." : "Hello ikas team,",
            ikasGold[index].support[0].text,
            "I’m interested in engineering work in this area and would welcome a pointer to your official careers page.",
            "Thanks,\nKarera test candidate",
          ]);
          return { id, status: "draft", claims: review.draft.claims };
        });
        const report = scoreOutreach({ cases: ikasGold, observations });
        expect(report.claimSupport).toMatchObject({ numerator: 2, denominator: 2 });
        expect(report.expectedSupportedDraftCoverage).toMatchObject({ numerator: 2, denominator: 2 });
        expect(report.correctAbstentions).toMatchObject({ numerator: 1, denominator: 1 });
        expect(report.unexpectedDrafts).toBe(0);
        expect(report.caseResults[2]).toMatchObject({ id: ikasGold[2].id, status: "blocked" });
        expect(report.contactOrChannelHits.rate).toBeNull();
        expect(report.initialSendAudit).toBeNull();
      }
      expect(blockedFetch).not.toHaveBeenCalled();
    } finally {
      blockedFetch.mockRestore();
    }
  });

  it("deduplicates the dry-run receipt and blocks approval after pre-approval cancellation", () => {
    const input = { recipients: ["sample-1"], tone: "concise", followUpDays: [3, 8] };
    const record = createCampaign(owner, input, at);
    const ref = { reviewId: record.review.reviewId, expectedPayloadHash: record.review.payloadHash };
    const first = transitionCampaign(record, owner, { type: "approve", ...ref }, at);
    const retry = transitionCampaign(first.record, owner, { type: "approve", ...ref }, new Date(at.getTime() + 60_000));
    expect(retry).toEqual({ changed: false, record: first.record });
    expect(first.record.review.receipt).toMatchObject({ emailsSent: 0, scheduledJobs: 0, hypotheticalFollowUps: 2 });
    const cancelled = transitionCampaign(record, owner, { type: "cancel", ...ref }, at);
    expect(cancelled.record.review.receipt).toBeNull();
    expect(() => transitionCampaign(cancelled.record, owner, { type: "approve", ...ref }, at)).toThrow();
  });
});

it("replays the synthetic evidence and stop matrix without network or delivery", async () => {
  const blocked = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network in offline evaluation"));
  try {
    const report = await offlinePreflight();
    expect(blocked).not.toHaveBeenCalled();
    await expect(JSON.stringify(report, null, 2) + "\n").toMatchFileSnapshot("./offline-preflight.json");
  } finally {
    blocked.mockRestore();
  }
});
