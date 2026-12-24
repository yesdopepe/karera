import { describe, expect, it } from "vitest";

import { bodyLimit, contentSecurityPolicy, refuseRequest, securityHeaders } from "./http-policy";

const own = "https://karera.example.com";
const ask = (method: string, headers: Record<string, string>, pathname = "/api/trpc/campaign.approve") => refuseRequest({ method, headers: new Headers(headers), pathname }, [own]);

describe("requests", () => {
  it("lets a page read, and lets only Karera's own pages change something", () => {
    expect(ask("GET", {})).toBeNull();
    expect(ask("POST", { origin: own, "content-length": "20" })).toBeNull();
    for (const origin of ["https://attacker.example", "null", own + ".attacker.example", own + ":8443", "http://karera.example.com", ""]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) expect(ask(method, { origin }), `${method} from ${origin}`).toMatchObject({ status: 403 });
    }
    // Programs that send no Origin have no business changing things here either.
    expect(ask("DELETE", { cookie: "session=1" })).toMatchObject({ status: 403 });
  });

  it("refuses a body that is too large or of unknown size", () => {
    expect(ask("POST", { origin: own, "content-length": String(bodyLimit("/api/trpc/x")) })).toBeNull();
    expect(ask("POST", { origin: own, "content-length": String(bodyLimit("/api/trpc/x") + 1) })).toMatchObject({ status: 413 });
    expect(ask("POST", { origin: own, "content-length": "many" })).toMatchObject({ status: 413 });
    expect(ask("POST", { origin: own, "transfer-encoding": "chunked" })).toMatchObject({ status: 411 });
  });

  it("gives a path its own limit without giving it to a neighbour", () => {
    expect(bodyLimit("/api/auth/sign-in/email")).toBeLessThan(bodyLimit("/api/trpc/x"));
    expect(bodyLimit("/api/authors")).toBe(bodyLimit("/api/trpc/x"));
    expect(bodyLimit("/account/application-preview/profile/resume/file")).toBeGreaterThan(2_000_000);
    expect(bodyLimit("/account/application-preview/profile/resume/file-other")).toBe(bodyLimit("/"));
  });
});

describe("responses", () => {
  const rules = (policy: string) => new Map(policy.split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]));

  it("runs only scripts that carry the nonce", () => {
    const policy = rules(contentSecurityPolicy({ nonce: "abc", development: false, https: true }));
    expect(policy.get("script-src")).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'"]);
    for (const name of ["object-src", "base-uri", "frame-src", "frame-ancestors"]) expect(policy.get(name), name).toEqual(["'none'"]);
    // Nothing a page loads or sends may go to another site.
    for (const name of ["default-src", "connect-src", "font-src", "form-action"]) expect(policy.get(name), name).toEqual(["'self'"]);
    expect(policy.has("upgrade-insecure-requests")).toBe(true);
    expect([...policy.values()].flat().filter((source) => /^https?:|\*/.test(source))).toEqual([]);
  });

  it("loosens nothing but the development build", () => {
    expect(rules(contentSecurityPolicy({ nonce: "abc", development: true, https: false })).get("script-src")).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy({ nonce: "abc", development: false, https: true })).not.toContain("unsafe-eval");
  });

  it("asks for HTTPS only where there is HTTPS", () => {
    expect(securityHeaders(true)["Strict-Transport-Security"]).toContain("max-age=31536000");
    expect(securityHeaders(false)).not.toHaveProperty("Strict-Transport-Security");
  });
});
