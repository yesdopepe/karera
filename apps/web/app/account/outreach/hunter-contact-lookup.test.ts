import { describe, expect, it, vi } from "vitest";
import { hunterLookupRoute, requestHunterContacts } from "./hunter-contact-lookup";

const target = { companyId: "docker-container-tooling", domain: "docker.com" };
const candidate = {
  kind: "mailbox", provider: "hunter", domain: "docker.com", email: "synthetic-karera-fixture@docker.com",
  name: "Synthetic Fixture", position: "Fixture role", sourceUrl: "https://www.docker.com/fixture-not-a-real-page",
  provenance: "provider-reported-public", confidence: 83, verification: "unverified", canSend: false,
};
const signal = new AbortController().signal;

describe("explicit Hunter contact lookup UI contract", () => {
  it("sends only the confirmed reviewed company and projects read-only candidate details", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ state: "available", target, candidates: [candidate] }));
    const result = await requestHunterContacts(signal, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(hunterLookupRoute, {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json" }, signal,
      body: '{"intent":"find-public-work-contacts","companyId":"docker-container-tooling","confirmDomain":"docker.com"}',
    });
    expect(result).toEqual({ state: "available", candidates: [{
      email: candidate.email, name: candidate.name, position: candidate.position, sourceUrl: candidate.sourceUrl,
    }] });
  });

  it("keeps verified-no-results, limits, missing config and temporary failure distinct without retries", async () => {
    for (const [status, body, expected] of [
      [200, { state: "available", target, candidates: [] }, "available"],
      [503, { state: "disabled" }, "disabled"],
      [503, { state: "unavailable" }, "unavailable"],
      [429, { state: "daily-limit" }, "daily-limit"],
      [429, { state: "provider-limited" }, "provider-limited"],
      [409, { state: "confirmation-required", target }, "recheck"],
      [401, { state: "sign-in-required" }, "sign-in-required"],
    ] as const) {
      const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
      expect((await requestHunterContacts(signal, send)).state).toBe(expected);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("fails closed if a response changes the company or suggests a confirmed/sending contact", async () => {
    for (const invalid of [
      { target: { ...target, domain: "other.example" }, candidates: [candidate] },
      { target, candidates: [{ ...candidate, verification: "verified" }] },
      { target, candidates: [{ ...candidate, canSend: true }] },
      { target, candidates: [{ ...candidate, email: "test@example.invalid" }] },
      { target, candidates: [{ ...candidate, sourceUrl: "javascript:alert(1)" }] },
      { target, candidates: [{ ...candidate, sourceUrl: "https://docker.com@other.example/" }] },
      { target, candidates: [{ ...candidate, sourceUrl: "https://other.example/document" }] },
    ]) {
      const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ state: "available", ...invalid }));
      expect(await requestHunterContacts(signal, send)).toEqual({ state: "unavailable" });
      expect(send).toHaveBeenCalledTimes(1);
    }
  });
});
