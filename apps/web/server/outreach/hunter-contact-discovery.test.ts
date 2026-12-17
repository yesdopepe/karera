import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { createHunterContactDiscovery } from "./hunter-contact-discovery";

afterEach(() => vi.useRealTimers());

const fakeKey = "synthetic-key-not-valid";
const company = "example.com";
const URL_PREFIX = "https://api.hunter.io/v2/domain-search?";
const evidence = { domain: "careers.example.com", uri: "https://careers.example.com/team", still_on_page: true };
const contact = {
  value: "ada@example.com", type: "personal", provenance: "found", confidence: 97,
  first_name: "Ada", last_name: "Test", position: "Talent Partner", sources: [evidence],
  phone_number: "unused", verification: { status: "valid" },
};
const approved = () => true;
const wrap = (emails: unknown[] = [contact]) => ({ data: { domain: company, disposable: false, webmail: false, emails } });
const client = (request: typeof fetch, options?: Partial<Parameters<typeof createHunterContactDiscovery>[0]>) =>
  createHunterContactDiscovery({ apiKey: fakeKey, allowedDomains: company, authorizeDomain: approved, request, ...options });

test("only sends canonical allowlisted domain over one fixed no-redirect request", async () => {
  let allowed: string | undefined;
  let calls = 0;
  const result = await client(async (input, init) => {
    calls++;
    assert.equal(allowed, company);
    assert.equal(input, URL_PREFIX + "domain=example.com&type=personal&provenance=found&required_field=full_name%2Cposition&limit=10");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-API-KEY"), fakeKey);
    assert.equal(headers.get("Accept"), "application/json");
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.referrerPolicy, "no-referrer");
    assert.equal(init?.body, undefined);
    assert.ok(init?.signal instanceof AbortSignal);
    return Response.json(wrap());
  }, { allowedDomains: "other.example.org, EXAMPLE.COM ", authorizeDomain: async (domain) => {
    allowed = domain;
    return true;
  } }).search("EXAMPLE.COM");
  assert.equal(calls, 1);
  assert.deepEqual(result, { state: "available", candidates: [{
    kind: "mailbox", provider: "hunter", domain: company, email: contact.value, name: "Ada Test",
    position: contact.position, sourceUrl: evidence.uri, provenance: "provider-reported-public",
    confidence: 97, verification: "unverified", canSend: false,
  }] });
});

test("disabled, invalid, unallowlisted, and unconfirmed inputs make zero provider requests", async () => {
  let calls = 0;
  let confirmations = 0;
  const fetcher = (async () => { calls++; throw new Error("unexpected request"); }) as typeof fetch;
  for (const apiKey of [undefined, "", " ", "secret\n"]) {
    assert.deepEqual(await client(fetcher, { apiKey }).search(company), { state: "disabled" });
  }
  for (const allowedDomains of [undefined, "", "*.example.com", "https://example.com", "example.com,"]) {
    assert.deepEqual(await client(fetcher, { allowedDomains }).search(company), { state: "disabled" });
  }
  const denying = client(fetcher, { authorizeDomain: () => { confirmations++; return false; } });
  for (const input of [null, {}, [], "https://example.com", "user@example.com", "example.com?x=1",
    "example.com/path", "example.com\n", "example.com.", "example.com:80", "127.0.0.1", "::1",
    "example.local", "localhost", "x.-com", "x..com", "x.internal"]) {
    assert.deepEqual(await denying.search(input), { state: "blocked", reason: "invalid-domain" }, String(input));
  }
  for (const input of ["team.example.com", "example.com.other.org", "other.org"]) {
    assert.deepEqual(await denying.search(input), { state: "blocked", reason: "not-allowlisted" }, input);
  }
  assert.equal(confirmations, 0);
  assert.deepEqual(await denying.search(company), { state: "blocked", reason: "not-confirmed" });
  assert.equal(confirmations, 1);
  assert.deepEqual(await client(fetcher, { authorizeDomain: () => { throw new Error(fakeKey); } }).search(company),
    { state: "blocked", reason: "not-confirmed" });
  assert.equal(calls, 0);
});

test("only accepts named source-backed work addresses and deduplicates without trusting provider verification", async () => {
  const row = (value: string, patch: Record<string, unknown> = {}) => ({ ...contact, value, ...patch });
  const entries = [
    row("lost@example.com", { provenance: "previously_found" }),
    row("guessed@example.com", { provenance: "inferred" }),
    row("team@example.com", { type: "generic" }),
    row("private@example.org"),
    row("nested@mail.example.com"),
    row("retired@example.com", { sources: [{ ...evidence, still_on_page: false }] }),
    row("nameless@example.com", { first_name: null }),
    row("fake\n@example.com"),
    row("Ada@Example.com", { confidence: -1, sources: [{ ...evidence, uri: "https://other.example.net/team" }, evidence] }),
    row("ada@example.com"),
  ];
  const result = await client(async () => Response.json(wrap(entries))).search(company);
  assert.equal(result.state, "available");
  if (result.state !== "available") assert.fail();
  assert.deepEqual(result.candidates.map(({ email, sourceUrl, confidence, canSend }) => ({ email, sourceUrl, confidence, canSend })),
    [{ email: "Ada@example.com", sourceUrl: evidence.uri, confidence: null, canSend: false }]);
});

test("filters stale, forged, insecure, ambiguous, and untrusted source evidence", async () => {
  const rejectedSources = [
    { ...evidence, uri: "javascript:alert(1)" },
    { ...evidence, uri: "http://careers.example.com/team" },
    { ...evidence, uri: "https://careers.example.com.other.org/team", domain: "careers.example.com.other.org" },
    { ...evidence, uri: "https://careers.example.com@other.org/team" },
    { ...evidence, uri: "https://user:password@careers.example.com/team" },
    { ...evidence, uri: "https://careers.example.com:8443/team" },
    { ...evidence, uri: "https://careers.example.com/team?token=not-for-display" },
    { ...evidence, uri: "https://careers.example.com/team#context" },
    { ...evidence, domain: "other.org" },
  ];
  const output = await client(async () => Response.json(wrap([{ ...contact, sources: rejectedSources }]))).search(company);
  assert.deepEqual(output, { state: "available", candidates: [] });
});

test("maps empty, unsupported, webmail and disposable domains to zero candidates", async () => {
  for (const fixture of [wrap([]), { data: { domain: null, emails: [] } },
    { data: { ...wrap().data, webmail: true } }, { data: { ...wrap().data, disposable: true } }]) {
    assert.deepEqual(await client(async () => Response.json(fixture)).search(company), { state: "available", candidates: [] });
  }
});

test("changed domain, overflow, malformed MIME/body, and redirects fail closed", async () => {
  const overflow = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(128 * 1024)); controller.enqueue(new Uint8Array([1])); controller.close(); },
  }), { headers: { "Content-Type": "application/json" } });
  const foreignUrl = new Response("{}", { headers: { "Content-Type": "application/json" } });
  Object.defineProperty(foreignUrl, "url", { value: "https://other.example.org/" });
  const fixtures = [Response.json({ data: { ...wrap().data, domain: "other.org" } }),
    Response.json(wrap(Array.from({ length: 11 }, () => contact))),
    Response.json({ data: { domain: company, emails: [] } }), Response.json({ errors: [] }), Response.json(null),
    new Response(JSON.stringify(wrap()), { headers: { "Content-Type": "text/html" } }),
    new Response("not JSON", { headers: { "Content-Type": "application/json" } }),
    new Response("{}", { headers: { "Content-Type": "application/json", "Content-Length": "131073" } }),
    new Response(new Uint8Array([255]), { headers: { "Content-Type": "application/json" } }),
    foreignUrl, overflow];
  for (const response of fixtures) {
    assert.deepEqual(await client(async () => response).search(company), { state: "unavailable", reason: "invalid-response" });
  }
  assert.equal((await client(async () => Response.redirect("https://elsewhere.example.org/")).search(company)).state, "unavailable");
});

test("unavailable responses never expose echoed API key, error body, or raw fetch exceptions; no retry", async () => {
  let calls = 0;
  for (const [status, reason] of [[401, "provider-auth"], [403, "provider-auth"], [429, "provider-limited"],
    [400, "provider-unavailable"], [503, "provider-unavailable"]] as const) {
    const result = await client(async () => { calls++; return Response.json({ errors: [fakeKey, contact] }, { status }); }).search(company);
    assert.deepEqual(result, { state: "unavailable", reason });
    assert.ok(!JSON.stringify(result).includes(fakeKey));
  }
  assert.equal(calls, 5);
  assert.deepEqual(await client(async () => { throw new Error(fakeKey); }).search(company),
    { state: "unavailable", reason: "provider-unavailable" });
});

test("deadline covers confirmation and stalled fetch without retried calls", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let lateApprove: (value: boolean) => void = () => {};
  let calls = 0;
  const expiringApproval = client(async () => { calls++; throw new Error("unexpected request"); }, {
    authorizeDomain: () => new Promise((resolve) => { lateApprove = resolve; }),
  }).search(company);
  vi.advanceTimersByTime(3_000);
  assert.deepEqual(await expiringApproval, { state: "unavailable", reason: "timeout" });
  lateApprove(true);
  await Promise.resolve();
  assert.equal(calls, 0);

  let requestSignal: AbortSignal | undefined;
  const expiringFetch = client(async (_, init) => {
    calls++;
    requestSignal = init?.signal ?? undefined;
    return new Promise(() => {});
  }).search(company);
  await Promise.resolve();
  vi.advanceTimersByTime(3_000);
  assert.deepEqual(await expiringFetch, { state: "unavailable", reason: "timeout" });
  assert.equal(requestSignal?.aborted, true);
  assert.equal(calls, 1);
});

test("deadline also aborts and cancels a stalled response body", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let canceled = false;
  const body = new ReadableStream({ pull: () => new Promise(() => {}), cancel() { canceled = true; } });
  const response = new Response(body, { headers: { "Content-Type": "application/json" } });
  const result = client(async () => response).search(company);
  await Promise.resolve();
  await Promise.resolve();
  vi.advanceTimersByTime(3_000);
  assert.deepEqual(await result, { state: "unavailable", reason: "timeout" });
  assert.equal(canceled, true);
});
