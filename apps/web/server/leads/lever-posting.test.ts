import { describe, expect, it, vi } from "vitest";

import { makeLeverPostingReader } from "./public-leads";

const postingId = "a373385d-09ca-46b0-a23e-4a6044956fdd";
const hostedUrl = `https://jobs.lever.co/getmidas/${postingId}`;
const fixture = { id: postingId, text: "Data Platform Engineer", hostedUrl: hostedUrl + "?utm_source=fixture",
  applyUrl: "https://example.invalid/an-untrusted-apply-url", categories: { location: "Istanbul" },
  customQuestions: [{ question: "Unverified question", required: true }] };

describe("read-only Lever posting adapter", () => {
  it("reads a fixed public URL and returns only verified posting metadata", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(fixture));
    const result = await makeLeverPostingReader(fetcher)("getmidas", postingId);
    expect(result).toEqual({ status: "ready", posting: {
      id: `lever:getmidas:${postingId}`, company: "Midas", title: "Data Platform Engineer",
      provider: "Lever", location: "Istanbul", url: hostedUrl,
    } });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      `https://api.lever.co/v0/postings/getmidas/${postingId}?mode=json`,
      { method: "GET", headers: { Accept: "application/json" }, redirect: "error",
        signal: expect.any(AbortSignal), cache: "no-store" },
    );
  });

  it.each([["unknown", postingId], ["../getmidas", postingId], ["getmidas", postingId + "\n"],
    ["getmidas", postingId + "/apply"], ["__proto__", postingId]])("rejects invalid routes without network I/O", async (board, id) => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await makeLeverPostingReader(fetcher)(board, id)).toEqual({ status: "not_found" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([404, 410, 429, 500])("reports closure separately from upstream error (%s)", async (status) => {
    const read = makeLeverPostingReader(async () => new Response(null, { status }));
    expect(await read("getmidas", postingId)).toEqual({ status: status === 404 || status === 410 ? "not_found" : "unavailable" });
  });

  it.each([
    { id: "7787440d-dfb5-4947-b111-36d432e256ee" },
    { hostedUrl: hostedUrl.replace("/getmidas/", "/commencis/") },
    { hostedUrl: hostedUrl.replace("jobs.lever.co", "jobs.lever.co.example.invalid") },
    { hostedUrl: hostedUrl + "/apply" },
    { hostedUrl: hostedUrl.replace("https://", "https://name:secret@") },
    { text: "\u0000\u200B" },
  ])("fails closed when the posting does not match the requested resource", async (overrides) => {
    const read = makeLeverPostingReader(async () => Response.json({ ...fixture, ...overrides }));
    expect(await read("getmidas", postingId)).toEqual({ status: "unavailable" });
  });

  it("does not use oversized, invalid or redirected responses", async () => {
    const redirected = Response.json(fixture);
    Object.defineProperty(redirected, "redirected", { value: true });
    const responses = [
      redirected,
      new Response(JSON.stringify(fixture), { headers: { "Content-Type": "text/html" } }),
      Response.json(fixture, { headers: { "Content-Length": String(2 * 1024 * 1024 + 1) } }),
      Response.json({ ...fixture, garbage: "x".repeat(2 * 1024 * 1024) }),
      new Response("{", { headers: { "Content-Type": "application/json" } }),
    ];
    for (const response of responses) {
      const read = makeLeverPostingReader(async () => response);
      expect(await read("getmidas", postingId)).toEqual({ status: "unavailable" });
    }
  });
});
