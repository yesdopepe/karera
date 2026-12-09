import { describe, expect, it } from "vitest";
import type { AssistantHandoff } from "@/server/assistant/contract";
import { describeReview } from "./review-action";

function review(href: AssistantHandoff["href"]) {
  return describeReview({ href, label: "Review" });
}

describe("assistant review activity", () => {
  it("distinguishes a job-specific preview from an application chooser", () => {
    expect(review("/account/application-preview/greenhouse/8771512002")).toMatchObject({
      kind: "application", title: "Application preview", note: expect.stringContaining("Nothing has been submitted"),
    });
    expect(review("/account/application-preview")?.note).toMatch(/Review sample answers/);
  });

  it("describes a search as a link, not a claimed result", () => {
    expect(review("/account/leads?search=1&keyword=Engineer")?.note).toMatch(/Open the search/);
    expect(review("/account/leads?keyword=Engineer")).toBeNull();
  });

  it("labels a campaign approval as simulated", () => {
    expect(review("/account/outreach/campaign")?.note).toMatch(/simulation/);
    expect(review("/account/outreach")?.note).toMatch(/No email has been sent/);
  });

  it("does not classify unknown handoffs as activity", () => {
    expect(review("/account/application-preview/greenhouse/not-a-posting")).toBeNull();
  });
});
