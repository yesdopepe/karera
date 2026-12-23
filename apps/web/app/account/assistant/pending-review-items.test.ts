import { describe, expect, it } from "vitest";
import type { ApplicationRunView } from "@/server/assistant/runs/application-run-service";
import { pendingReviewItems } from "./pending-review-items";

const runId = "4734ab70-2235-4580-a224-a80e5ad1783e";
const researchId = "2c47fb97-1952-47a5-acf0-027993c36c18";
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
    expect(pendingReviewItems(null, { items: [{ researchId, title: "Interest in engineering" }], hasMore: false })).toEqual([{
      key: "outreach:" + researchId, title: "Interest in engineering",
      detail: "Outreach draft · Not in a campaign yet · Not sent",
      href: "/account/outreach/" + researchId,
    }]);
  });

  it("omits unusable identities rather than constructing an alternative route", () => {
    expect(pendingReviewItems({ ...ready, state: "review_ready", review: { ...review, jobId: "../1938" } } as ApplicationRunView, {
      items: [{ researchId: "missing", title: "Ambiguous draft" }, { researchId, title: "" }], hasMore: false,
    })).toEqual([]);
  });
});
