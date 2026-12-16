import { describe, expect, it } from "vitest";

import { reviewCountLabel } from "./review-count-label";

describe("application review count labels", () => {
  it.each([
    [0, "requirement", "0 requirements"],
    [1, "requirement", "1 requirement"],
    [4, "requirement", "4 requirements"],
    [0, "option", "0 options"],
    [1, "option", "1 option"],
    [7, "option", "7 options"],
  ] as const)("keeps the number and labels %i %s correctly", (count, noun, label) => {
    expect(reviewCountLabel(count, noun)).toBe(label);
  });
});
