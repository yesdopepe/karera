import { describe, expect, it } from "vitest";
import { makePilotReview, pilotInput, pilotSource, themeSource, topicForSource } from "./pilot";

describe("the curated outreach pilot", () => {
  it("links a supported claim to the reviewed source and uses a fixed synthetic recipient", () => {
    const review = makePilotReview({ tone: "concise", claim: "documented-api" })!;
    expect(review.draft.recipient).toBe("outreach-pilot@example.com");
    expect(review.draft.claims[0].evidenceIds).toEqual([pilotSource.id]);
    expect(review.draft.body).toContain(review.draft.claims[0].text);
  });

  it("attributes only the early-access theme claim to the corresponding official source", () => {
    const review = makePilotReview({ tone: "warm", claim: "documented-theme" })!;
    expect(review.evidence).toEqual(themeSource);
    expect(review.draft.claims).toEqual([{
      text: "ikas publishes early-access documentation for building storefront themes.",
      kind: "company",
      portfolioRecordIds: [],
      evidenceIds: [themeSource.id],
    }]);
    expect(review.draft.body).toContain(review.draft.claims[0].text);
    expect(review.draft.body).not.toContain("GraphQL");
    expect(review.evidence.summary).toContain("does not describe a job opening");
    expect(topicForSource(review.evidence.id)).toBe("documented-theme");
    expect(topicForSource(pilotSource.id)).toBe("documented-api");
    expect(pilotInput.safeParse({ ...review.input, url: "https://example.com/fake-proof" }).success).toBe(false);
  });

  it("rejects a hiring claim even though it refers to the same genuine source", () => {
    expect(makePilotReview({ tone: "warm", claim: "hiring-claim" })).toBeNull();
  });

  it("rebuilds wording without changing source or recipient and rejects arbitrary content", () => {
    const concise = makePilotReview({ tone: "concise", claim: "documented-api" })!;
    const warm = makePilotReview({ tone: "warm", claim: "documented-api" })!;
    expect(warm.draft.body).not.toBe(concise.draft.body);
    expect(warm.draft.claims).toEqual(concise.draft.claims);
    expect(pilotInput.safeParse({ ...warm.input, recipient: "not-allowed@example.com" }).success).toBe(false);
  });
});
