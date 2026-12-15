import { describe, expect, it } from "vitest";
import { outreachReviewHref, reviewDraftId } from "./review-location";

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
});
