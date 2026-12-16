import { describe, expect, it } from "vitest";
import { isPendingReviewsRequest } from "./conversation-utility-request";

describe("local review queue phrases", () => {
  it.each(["Pending reviews", "What needs my review?", "SHOW ME MY pending reviews!", "What do I need to review?"])("opens only the queue for %s", (value) => {
    expect(isPendingReviewsRequest(value)).toBe(true);
  });
  it.each(["Review this Greenhouse application", "start a campaign", "show me pending reviews for a different account", "Send pending reviews", ""])("does not intercept %s", (value) => {
    expect(isPendingReviewsRequest(value)).toBe(false);
  });
});
