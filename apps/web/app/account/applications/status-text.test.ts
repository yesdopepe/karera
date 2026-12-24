import { describe, expect, it } from "vitest";

import { explain, nothingSent, statusTag } from "./status-text";

describe("what an application says about itself", () => {
  it.each([
    ["ready_for_preview", null, true], ["needs_user", "captcha", true], ["needs_user", "form_changed", true], ["failed", "unreachable", true],
    ["needs_user", "refused", false], ["needs_user", "not_received", false], ["queued", null, false], ["submitting", null, false], ["outcome_unknown", null, false], ["submitted", null, false],
  ] as const)("%s with %s: nothing was sent is %s", (status, reason, nothing) => {
    expect(nothingSent({ status, reason })).toBe(nothing);
    const text = explain({ status, reason, missing: 0 }, "Example Company", "Lever")?.text ?? "";
    // The explanation may not contradict it.
    if (!nothing) expect(text).not.toMatch(/nothing (?:was|has been) sent/i);
  });

  it("asks for another review after the form changed, not for finishing by hand", () => {
    expect(statusTag({ status: "needs_user", reason: "form_changed", missing: 0 }).text).toBe("Review again");
    expect(statusTag({ status: "needs_user", reason: "captcha", missing: 0 }).text).toBe("Finish it yourself");
  });
});
