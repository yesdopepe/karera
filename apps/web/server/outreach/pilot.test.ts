import { describe, expect, it } from "vitest";
import { makePilotReview, pilotInput, pilotSource } from "./pilot";

describe("the curated outreach pilot", () => {
  it("links a supported claim to the reviewed source and uses a fixed synthetic recipient", () => {
    const review = makePilotReview({ tone: "concise", claim: "documented-api" })!;
    expect(review.draft.recipient).toBe("outreach-pilot@example.com");
    expect(review.draft.claims[0].evidenceIds).toEqual([pilotSource.id]);
    expect(review.draft.body).toContain(review.draft.claims[0].text);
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
