import { expect, it, vi } from "vitest";
import { createHunterContactHandler } from "./hunter-contact-http";

const origin = "https://workspace.example.com";
const endpoint = origin + "/api/outreach/contact-discovery";
const lookup = { intent: "find-public-work-contacts", companyId: "docker-container-tooling", confirmDomain: "docker.com" };
const body = (value: unknown = lookup) => JSON.stringify(value);
function req(data: string = body(), headers: Record<string, string> = {}, method = "POST", url = endpoint) {
  return new Request(url, { method, headers: {
    Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", ...headers,
  }, body: method === "POST" ? data : undefined });
}

const provider = () => Response.json({
  data: { domain: "docker.com", webmail: false, disposable: false, emails: [{
    value: "synthetic.fixture@docker.com", type: "personal", provenance: "found",
    first_name: "Synthetic", last_name: "Fixture", position: "Fixture only", confidence: 80,
    sources: [{ domain: "www.docker.com", uri: "https://www.docker.com/test-fixture", still_on_page: true }],
  }] },
});

function setup() {
  const deps = {
    getUserId: vi.fn(async (_request: Request): Promise<string | null> => "signed-in-owner"),
    trustedOrigins: () => [origin, "https://trusted-but-different.example.com"],
    claimLookup: vi.fn(async (_ownerId: string) => true),
    config: vi.fn((): { apiKey?: string; allowedDomains?: string } =>
      ({ apiKey: "synthetic-fixture-key", allowedDomains: "docker.com" })),
    request: vi.fn<typeof fetch>().mockImplementation(async () => provider()),
  };
  const post = createHunterContactHandler({
    ...deps,
    config: () => {
      const value = deps.config();
      return { apiKey: value.apiKey, allowedDomains: value.allowedDomains };
    },
  });
  return { deps, post };
}

it("returns only read-only source candidates to the signed-in owner; uses exact server-reviewed domain", async () => {
  const { deps, post } = setup();
  const response = await post(req());
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(null);
  expect(deps.claimLookup).toHaveBeenCalledExactlyOnceWith("signed-in-owner");
  expect(deps.request).toHaveBeenCalledOnce();
  expect(new URL(String(deps.request.mock.calls[0]?.[0])).searchParams.get("domain")).toBe("docker.com");
  expect(await response.json()).toEqual({
    state: "available", target: { companyId: "docker-container-tooling", domain: "docker.com" },
    candidates: [expect.objectContaining({
      email: "synthetic.fixture@docker.com", canSend: false, verification: "unverified",
      provenance: "provider-reported-public",
    })],
  });
});

it("denies before quota or provider on no auth, invalid origin, and cross-origin attempts", async () => {
  const { deps, post } = setup();
  for (const payload of [
    req(body(), { Origin: "https://bad.example.com" }),
    req(body(), { Origin: "" }),
    req(body(), { Origin: "https://trusted-but-different.example.com" }),
    req(body(), { "Sec-Fetch-Site": "cross-site" }),
    req(body(), {}, "POST", "https://untrusted.example.com/api/outreach/contact-discovery"),
  ]) expect((await post(payload)).status).toBe(403);
  deps.getUserId.mockResolvedValue(null);
  expect((await post(req())).status).toBe(401);
  expect(deps.claimLookup).not.toHaveBeenCalled();
  expect(deps.config).not.toHaveBeenCalled();
  expect(deps.request).not.toHaveBeenCalled();
});

it("requires typed exact same-company confirmation and rejects client target/identity overrides", async () => {
  const { deps, post } = setup();
  for (const bad of [
    body({ ...lookup, confirmDomain: "other.example.com" }), body({ ...lookup, confirmDomain: "Docker.com" }),
    body({ ...lookup, confirmDomain: "https://www.docker.com" }), body({ ...lookup, confirmDomain: "www.docker.com" }),
  ]) expect((await post(req(bad))).status).toBe(409);
  expect((await post(req(body({ ...lookup, companyId: "unreviewed" })))).status).toBe(404);
  expect((await post(req(body({ ...lookup, ownerId: "other-owner" })))).status).toBe(400);
  expect((await post(req(body({ ...lookup, email: "target@example.com" })))).status).toBe(400);
  expect((await post(req(body({ ...lookup, intent: "send" })))).status).toBe(400);
  expect((await post(req("{"))).status).toBe(400);
  expect((await post(req(body(), { "Content-Type": "text/plain" }))).status).toBe(415);
  expect((await post(req("a".repeat(513)))).status).toBe(413);
  expect((await post(req(body(), {}, "GET"))).status).toBe(405);
  expect(deps.claimLookup).not.toHaveBeenCalled();
  expect(deps.request).not.toHaveBeenCalled();
});

it("does not use budget or network when absent credentials or disallowed domain disable the lookup", async () => {
  const { deps, post } = setup();
  deps.config.mockReturnValue({ allowedDomains: "docker.com" });
  expect((await post(req())).status).toBe(503);
  deps.config.mockReturnValue({ apiKey: "fake", allowedDomains: "other.example.com" });
  expect((await post(req())).status).toBe(403);
  expect(deps.claimLookup).not.toHaveBeenCalled();
  expect(deps.request).not.toHaveBeenCalled();
});

it("returns private owner bound errors without falling back to a fake candidate", async () => {
  const { deps, post } = setup();
  deps.claimLookup.mockResolvedValueOnce(false);
  const blocked = await post(req());
  expect(blocked.status).toBe(429);
  expect(await blocked.json()).toEqual({ state: "daily-limit" });
  deps.claimLookup.mockRejectedValueOnce(new Error("raw budget details"));
  const unavailable = await post(req());
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({ state: "unavailable" });
  expect(deps.request).not.toHaveBeenCalled();
  deps.request.mockResolvedValueOnce(Response.json({ error: "raw secret" }, { status: 429 }));
  const providerLimited = await post(req());
  expect(providerLimited.status).toBe(429);
  expect(await providerLimited.json()).toEqual({ state: "provider-limited" });
  expect(deps.request).toHaveBeenCalledOnce();
});

it("a disconnected caller cannot spend a new Hunter credit after budget admits", async () => {
  const { deps, post } = setup();
  const ac = new AbortController();
  deps.claimLookup.mockImplementationOnce(async () => { ac.abort(); return true; });
  const response = await post(new Request(req(), { signal: ac.signal }));
  expect(response.status).toBe(403);
  expect(deps.request).not.toHaveBeenCalled();
});
