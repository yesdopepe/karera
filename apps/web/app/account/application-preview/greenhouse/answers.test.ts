import { describe, expect, it } from "vitest";

import { blankDraft, buildReview, type ApplicationQuestion } from "./answers";

const questions = [
  { id: "first", label: "First name", required: true, suggest: "firstName" },
  { id: "last", label: "Last name", required: true, suggest: "lastName" },
  { id: "email", label: "Email", required: true, suggest: "email" },
  { id: "phone", label: "Phone", required: false, suggest: "phone" },
  { id: "resume", label: "Resume", required: true, suggest: null },
  { id: "custom", label: "Email for another person", required: true, suggest: null },
] as const satisfies readonly ApplicationQuestion[];

describe("real application review", () => {
  it("starts blank and counts only required blockers", () => {
    const review = buildReview(questions, blankDraft);
    expect(review.ready).toBe(0);
    expect(review.requiredOutstanding).toBe(5);
    expect(review.answers.map(({ state }) => state)).toEqual(["missing", "missing", "missing", "optional", "manual", "manual"]);
  });

  it("uses only explicitly matched contact questions and preserves formatted answers", () => {
    const review = buildReview(questions, {
      firstName: " Oğuz ", lastName: "Kaya", email: "sample@example.com", phone: "+90 (555) 555-0199",
    });
    expect(review.ready).toBe(4);
    expect(review.requiredOutstanding).toBe(2);
    expect(review.answers[0]).toMatchObject({ value: "Oğuz" });
    expect(review.answers[3]).toMatchObject({ value: "+90 (555) 555-0199" });
    expect(review.answers[5]).not.toHaveProperty("value");
  });

  it("does not offer malformed or multiline values for copy", () => {
    const review = buildReview(questions, {
      firstName: "Ada\nLovelace", lastName: "Kaya", email: "bad", phone: "+90 5ABC",
    });
    expect(review.answers.map(({ state }) => state)).toEqual(["invalid", "ready", "invalid", "invalid", "manual", "manual"]);
    expect(review.requiredOutstanding).toBe(4);
  });
});
