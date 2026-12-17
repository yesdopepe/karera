import { describe, expect, it, vi } from "vitest";
import { confirmedHunterResearchKey, hunterLookupRoute, requestHunterContacts } from "./hunter-contact-lookup";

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

it("offers lookups after the exact Docker site was checked regardless of careers-link outcome", () => {
  const checkedAt = "2026-12-17T02:00:00.000Z";
  const responseSha256 = "ab".repeat(32);
  const companySource = { url: "https://www.docker.com/company/", status: "careers-link-unconfirmed", responseSha256 };
  const sourceCheck = { schema: "karera-public-source-check/v1", targetId: target.companyId, checkedAt, companySource };
  const company = { state: "available", id: target.companyId, sourceCheck };
  expect(confirmedHunterResearchKey(company)).toBe(checkedAt + ":" + responseSha256);
  expect(confirmedHunterResearchKey({ ...company, sourceCheck: { ...sourceCheck,
    companySource: { ...companySource, status: "careers-link-confirmed" },
  } })).not.toBeNull();
  for (const sourceOverride of [
    { status: "not-checked" }, { url: "https://docs.docker.com/engine/" }, { url: "https://docker.com.example.invalid/company/" },
    { responseSha256: "" }, { responseSha256: "not-a-digest" },
  ]) {
    expect(confirmedHunterResearchKey({ ...company, sourceCheck: { ...sourceCheck, companySource: { ...companySource, ...sourceOverride } } })).toBeNull();
  }
  expect(confirmedHunterResearchKey({ ...company, state: "unsupported" })).toBeNull();
  expect(confirmedHunterResearchKey({ ...company, id: "another-company" })).toBeNull();
  expect(confirmedHunterResearchKey({ ...company, sourceCheck: { ...sourceCheck, targetId: "another-company" } })).toBeNull();
});
