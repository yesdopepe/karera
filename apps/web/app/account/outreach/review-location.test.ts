import { describe, expect, it } from "vitest";
import { outreachResearchHref, outreachReviewHref, reviewDraftId } from "./review-location";

const id = "a0a87df7-cc00-48b6-b1d2-a40c2c7daa30";

describe("outreach review location", () => {
  it("keeps the applicant inside the Assistant after saving a source-backed review", () => {
    expect(outreachReviewHref(true, id)).toBe(`/account/assistant?review=outreach&draft=${id}#draft-heading`);
    expect(outreachReviewHref(false, id)).toBe(`/account/outreach?draft=${id}#draft-heading`);
  });

  it("does not treat arrays or malformed selectors as a saved draft", () => {
    expect(reviewDraftId([id, id])).toBeNull();
    expect(reviewDraftId(`${id}&review=campaign`)).toBeNull();
    expect(outreachReviewHref(true, "//example.invalid")).toBe("/account/assistant?review=outreach#career-review");
    expect(outreachReviewHref(false)).toBe("/account/outreach");
  });
  it("opens research for the exact inline draft without falling back to another draft", () => {
    const id = "a1200a01-e064-4a9d-9067-f1d3e294e5bc";
    expect(outreachResearchHref(true, id)).toBe(`/account/assistant?review=outreach&draft=${id}&research=1#official-research`);
    expect(outreachResearchHref(false, id)).toBe("#official-research");
    expect(outreachResearchHref(true, "//example.invalid")).toBeNull();
    expect(outreachResearchHref(true)).toBeNull();
    expect(outreachResearchHref(true, id + "&draft=" + id)).toBeNull();
  });
});
