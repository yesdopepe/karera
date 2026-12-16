import { describe, expect, it } from "vitest";

import type { LeverFormQuestion } from "@/server/leads/lever-form";
import { buildLeverFormReview } from "./form-review";

const question = (id: string, requiredness: LeverFormQuestion["requiredness"], mapping: LeverFormQuestion["mapping"] = null): LeverFormQuestion =>
  ({ id, label: id, requiredness, mapping, kind: "text" });

describe("Lever next required question", () => {
  it("skips optional, unverified and approved required questions, keeping provider order", () => {
    const view = buildLeverFormReview([
      question("Optional", "optional"),
      question("Unverified", "unverified", "email"),
      question("Approved Email", "required", "email"),
      question("First unanswered", "required"),
      question("Second unanswered", "required"),
    ], { firstName: "Synthetic", lastName: "Applicant", email: "synthetic@example.test", phone: "+12345678" });
    expect(view).toMatchObject({
      knownRequired: 3, requiredOutstanding: 2, ready: 1, unverifiedCount: 1,
      nextRequired: { id: "First unanswered", label: "First unanswered" },
    });
    expect(view.answers[1].value).toBeNull();
  });

  it("does not show a next question when the only known required field is ready", () => {
    const view = buildLeverFormReview([
      question("Email", "required", "email"), question("Optional", "optional"), question("Unknown", "unverified"),
    ], { firstName: "Synthetic", lastName: "Applicant", email: "synthetic@example.test", phone: "+12345678" });
    expect(view).toMatchObject({ knownRequired: 1, requiredOutstanding: 0, unverifiedCount: 1, nextRequired: null });
  });

  it("does not treat a missing required list as all fields answered", () => {
    const view = buildLeverFormReview([question("Unverified", "unverified"), question("Optional", "optional")], null);
    expect(view).toMatchObject({ knownRequired: 0, requiredOutstanding: 0, nextRequired: null });
  });
});
