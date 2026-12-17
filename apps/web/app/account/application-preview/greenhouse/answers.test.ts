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

describe("approved country of residence", () => {
  const question: ApplicationQuestion = {
    id: "country", label: "What is your current country of residence?", required: true,
    suggest: "residenceCountry", controls: [{ kind: "single choice" }],
  };

  function review(residenceCountry: string, residenceOptions: string[]) {
    return buildReview([{ ...question, residenceOptions }], { ...blankDraft, residenceCountry });
  }

  it.each([
    [" USA ", "United States of America"],
    ["United States", "U.S."],
    ["u.k.", "United Kingdom"],
    ["United Arab Emirates", "UAE"],
    ["TÜRKİYE", "Turkey"],
    ["Turkiye", "Türkiye"],
    ["Canada", "CANADA"],
  ])("matches %s and preserves the published label %s", (country, label) => {
    const result = review(country, ["Germany", label]);
    expect(result.ready).toBe(1);
    expect(result.requiredOutstanding).toBe(0);
    expect(result.answers[0]).toMatchObject({ state: "ready", value: label });
  });

  it("keeps even an exact match manual when another equivalent option exists", () => {
    const result = review("USA", ["USA", "United States"]);
    expect(result.ready).toBe(0);
    expect(result.requiredOutstanding).toBe(1);
    expect(result.answers[0]).toMatchObject({ state: "manual" });
    expect(result.answers[0]).not.toHaveProperty("value");
  });

  it("does not infer residence from regions, nationality, partial labels or missing approval", () => {
    for (const country of ["England", "American", "United", "", "U.S. Virgin Islands"]) {
      const result = review(country, ["United Kingdom", "United States"]);
      expect(result.answers[0]).toMatchObject({ state: "manual" });
    }
    const result = buildReview([{ ...question, residenceOptions: ["USA"], requirementUnverified: true }],
      { ...blankDraft, residenceCountry: "United States" });
    expect(result.answers[0]).toMatchObject({ state: "manual" });
  });
});
