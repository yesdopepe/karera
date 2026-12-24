import { describe, expect, it } from "vitest";

import { orderLabel } from "./words";

const job = (postedAt: string | null, reasons: { tone: "for"; text: string; answerId: null }[] = []) => ({ postedAt, reasons });
const reason = { tone: "for" as const, text: "Close to your approved profile", answerId: null };

describe("the name of the list order", () => {
  it("says newest first only when the list is in that order", () => {
    expect(orderLabel([job("2026-12-24T00:00:00.000Z"), job(null), job("2026-12-20T00:00:00.000Z")])).toBe("Newest first");
    // Ranked by profile, but no single job is close enough to say so.
    expect(orderLabel([job("2026-12-01T00:00:00.000Z"), job("2026-12-20T00:00:00.000Z")])).toBe("Best first");
    expect(orderLabel([job("2026-12-24T00:00:00.000Z", [reason]), job("2026-12-20T00:00:00.000Z")])).toBe("Best first");
  });
});
