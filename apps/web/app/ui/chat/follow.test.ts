import { describe, expect, it } from "vitest";

import { followAfterScroll, isAtEnd } from "./follow";

const at = (top: number, height = 1000, view = 400) => ({ top, height, view });

describe("following a streaming reply", () => {
  it("stops as soon as the person scrolls up past the end", () => {
    expect(followAfterScroll(true, 600, at(500))).toBe(false);
  });

  it("keeps following when text arrives before our own scroll event", () => {
    // We scrolled to 600, then 200px of text arrived. Nobody moved.
    expect(followAfterScroll(true, 600, at(600, 1200))).toBe(true);
  });

  it("does not start again while the person reads further down but not to the end", () => {
    expect(followAfterScroll(false, 100, at(300))).toBe(false);
  });

  it("starts again at the end, and when shorter content pulls the view up", () => {
    expect(followAfterScroll(false, 300, at(590))).toBe(true);
    expect(followAfterScroll(true, 600, at(200, 600))).toBe(true);
  });

  it("treats a thread shorter than the window as read", () => {
    expect(isAtEnd(at(0, 300))).toBe(true);
  });
});
