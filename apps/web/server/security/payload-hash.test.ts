import { describe, expect, it } from "vitest";

import { canonicalJson, hashPayload } from "./payload-hash";

describe("payload hash", () => {
  it("is stable across object key ordering", () => {
    const first = { b: 2, a: { y: true, x: "value" } };
    const second = { a: { x: "value", y: true }, b: 2 };

    expect(canonicalJson(first)).toBe(canonicalJson(second));
    expect(hashPayload(first)).toBe(hashPayload(second));
  });

  it("changes when an approved payload changes", () => {
    const before = { recipient: "test@example.com", subject: "Hello" };
    const after = { recipient: "test@example.com", subject: "Changed" };

    expect(hashPayload(before)).not.toBe(hashPayload(after));
  });

  it("rejects non-finite numeric values", () => {
    expect(() => canonicalJson({ score: Number.NaN })).toThrow(
      "Payload contains a non-finite number",
    );
  });
});
