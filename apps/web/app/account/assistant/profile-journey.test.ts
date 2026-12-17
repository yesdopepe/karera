import { describe, expect, it } from "vitest";
import { profileFromReview, reviewFromProfile } from "./profile-journey";

const leverId = "5934d4a2-14d7-4056-a336-b470b60df581";

describe("posting to application facts and back", () => {
  it("returns to the same inline Greenhouse posting and filters, without exposing unrelated inputs", () => {
    const query = new URLSearchParams({
      review: "application", job: "6543219874", inline: "1", search: "1", keyword: " Data engineer ",
      location: "Remote", next: "https://example.invalid", answer: "private", draft: "foreign",
    });
    const href = profileFromReview(query, true);
    expect(href).toBe("/account/assistant?review=profile&job=6543219874&inline=1&search=1&keyword=Data+engineer&location=Remote&facts=work#career-review");
    expect(reviewFromProfile(Object.fromEntries(new URL(href, "https://example.invalid").searchParams)))
      .toBe("/account/assistant?review=application&job=6543219874&inline=1&search=1&keyword=Data+engineer&location=Remote");
  });

  it("returns to the exact Lever board without forcing the work facts disclosure", () => {
    const query = new URLSearchParams({ review: "application", board: "getmidas", job: leverId });
    expect(profileFromReview(query, false)).toBe("/account/assistant?review=profile&job=" + leverId + "&board=getmidas#career-review");
    expect(reviewFromProfile({ review: "profile", board: "getmidas", job: leverId }))
      .toBe("/account/assistant?review=application&job=" + leverId + "&board=getmidas#career-review");
  });

  it("drops ambiguous or unsupported job data in either direction", () => {
    for (const tail of ["job=1&job=2", "job=1&board=", "job=https://example.invalid", "job=01", "job=" + leverId + "&board=unknown", "job=1&review=leads"]) {
      expect(profileFromReview(new URLSearchParams("review=application&" + tail), false))
        .toBe("/account/assistant?review=profile#career-review");
    }
    expect(reviewFromProfile({ review: "profile", job: ["1", "2"] })).toBeNull();
    expect(reviewFromProfile({ review: "profile", board: ["getmidas"], job: leverId })).toBeNull();
    expect(reviewFromProfile({ review: "leads", job: "2" })).toBeNull();
  });
});
