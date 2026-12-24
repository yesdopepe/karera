import { describe, expect, it } from "vitest";

import { sendsMessage } from "./composer-key";

const press = (change: Partial<Parameters<typeof sendsMessage>[0]>) =>
  sendsMessage({ key: "Enter", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, keyCode: 13, ...change });

describe("sending with the keyboard", () => {
  it("sends on Enter, also with Ctrl or Cmd", () => {
    expect(press({})).toBe(true);
    expect(press({ ctrlKey: true })).toBe(true);
    expect(press({ metaKey: true })).toBe(true);
  });

  it("makes a new line with Shift or Alt", () => {
    expect(press({ shiftKey: true })).toBe(false);
    expect(press({ altKey: true })).toBe(false);
  });

  it("does not send the Enter that confirms a composed character", () => {
    expect(press({ isComposing: true })).toBe(false);
    // Safari reports the key after composition has ended.
    expect(press({ keyCode: 229 })).toBe(false);
  });

  it("ignores every other key", () => {
    expect(press({ key: "a", keyCode: 65 })).toBe(false);
  });
});
