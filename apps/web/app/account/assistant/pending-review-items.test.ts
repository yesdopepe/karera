import { describe, expect, it } from "vitest";
import type { ApplicationRunView } from "@/server/assistant/runs/application-run-service";
import { campaignPlanRouteSelection, pendingReviewItems, savedCampaignPlanItems } from "./pending-review-items";

const runId = "4734ab70-2235-4580-a224-a80e5ad1783e";
const workflowId = "2c47fb97-1952-47a5-acf0-027993c36c18";
const base = { goal: { role: "Engineer", location: null }, runId, trace: [] };
const review = {
  id: runId,
  jobId: "1938",
  title: "Engineer · Northstar",
  preparedCount: 3,
  outstandingRequired: ["Are you authorized?"],
  source: "https://boards.greenhouse.io/northstar/jobs/1938",
};
const ready = { ...base, state: "review_ready", review } satisfies ApplicationRunView;

describe("pending review links", () => {
  it("uses the exact saved application and the page that prepares it", () => {
    expect(pendingReviewItems(ready, null)).toEqual([{
      key: "application:1938", title: "Engineer · Northstar",
      detail: "Greenhouse · Saved application · Not submitted",
      href: "/account/applications?url=https%3A%2F%2Fjob-boards.greenhouse.io%2Fgitlab%2Fjobs%2F1938",
    }]);
  });

  it("does not call unfinished research a pending review", () => {
    expect(pendingReviewItems({ ...base, state: "awaiting_location", question: "Where?" }, null)).toEqual([]);
    expect(pendingReviewItems({ ...base, state: "blocked", reason: "no_supported_match" }, null)).toEqual([]);
    expect(pendingReviewItems(null, null)).toEqual([]);
  });

  it("links exact pending outreach rather than the latest or a guessed draft", () => {
    expect(pendingReviewItems(null, { items: [{ workflowId, title: "Interest in engineering" }], hasMore: false })).toEqual([{
      key: "outreach:" + workflowId, title: "Interest in engineering",
      detail: "Outreach draft · Awaiting review · Not sent",
      href: "/account/assistant?review=outreach&draft=" + workflowId + "&inline=1",
    }]);
  });

  it("keeps saved plans distinct and links exactly one named plan", () => {
    expect(savedCampaignPlanItems([{ id: workflowId, name: "Prospective engineering teams" }])).toEqual([{
      key: "campaign:" + workflowId, title: "Prospective engineering teams",
      detail: "Saved plan · No delivery approval or schedule",
      href: "/account/assistant?review=campaign&plan=" + workflowId + "#career-review",
    }]);
    expect(savedCampaignPlanItems([{ id: "invalid", name: "Unknown" }, { id: workflowId, name: " " }])).toEqual([]);
    expect(campaignPlanRouteSelection([])).toEqual({ kind: "none" });
    expect(campaignPlanRouteSelection([workflowId, workflowId])).toEqual({ kind: "invalid" });
    expect(campaignPlanRouteSelection([workflowId + "&id=another"])).toEqual({ kind: "invalid" });
    expect(campaignPlanRouteSelection([workflowId.toUpperCase()])).toEqual({ kind: "plan", id: workflowId });
  });

  it("omits unusable identities rather than constructing an alternative route", () => {
    expect(pendingReviewItems({ ...ready, state: "review_ready", review: { ...review, jobId: "../1938" } } as ApplicationRunView, {
      items: [{ workflowId: "missing", title: "Ambiguous draft" }, { workflowId, title: "" }], hasMore: false,
    })).toEqual([]);
  });
});
