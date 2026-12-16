import { createHash } from "node:crypto";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { afterEach, describe, expect, it, vi } from "vitest";

import { companyHtml, companyUrl, factsHtml, factUrl, target } from "../../outreach/test-fixtures/reviewed-docker-html";
import type { TRPCContext } from "../context";
import { router } from "../init";
import { outreachRouter } from "./outreach";

const root = router({ outreach: outreachRouter });
const session = { user: { id: "docker-research-fixture" } } as TRPCContext["session"];
const document = (html: string) => new Response(html, { headers: { "content-type": "text/html" } });

function request(payload: unknown, authenticated = true) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: new Request("http://localhost/api/trpc/outreach.reviewedCompany", {
      method: "POST", body: JSON.stringify(payload), headers: { "content-type": "application/json" },
    }),
    router: root,
    createContext: () => ({
      requestId: "docker-research-fixture",
      session: authenticated ? session : null,
      db: new Proxy({} as TRPCContext["db"], { get: () => { throw new Error("Research must not touch the database"); } }),
    }),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("signed-in Docker research over HTTP", () => {
  it("authenticates and validates fixed IDs before it fetches anything", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect((await request({ id: target }, false)).status).toBe(401);
    expect((await request({ id: "other" })).status).toBe(400);
    expect((await request({ id: target, url: "https://example.invalid/" })).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("checks only two fixed URLs without credentials and returns browse-only evidence", async () => {
    const fetcher = vi.fn(async (url: unknown) => {
      if (url === factUrl) return document(factsHtml);
      if (url === companyUrl) return document(companyHtml);
      throw new Error("Unexpected request");
    });
    vi.stubGlobal("fetch", fetcher);
    const response = await request({ id: target });
    expect(response.status).toBe(200);
    const body = (await response.json()).result.data;
    expect(body).toMatchObject({
      state: "available", id: target, canSend: false,
      channel: { kind: "careers-page", email: null, canSend: false },
    });
    expect(body.evidence.fragments).toHaveLength(5);
    const digest = (html: string) => createHash("sha256").update(html, "utf8").digest("hex");
    expect(body.sourceCheck).toEqual({
      schema: "karera-public-source-check/v1", targetId: target,
      checkedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      claim: body.claim,
      documentation: { url: factUrl, responseSha256: digest(factsHtml), reviewedExcerpts: body.evidence.fragments },
      companySource: { url: companyUrl, status: "careers-link-confirmed", responseSha256: digest(companyHtml) },
      careersLink: { url: "https://www.docker.com/careers/", label: "Join our Team", browseOnly: true },
      vacancyVerified: false, draftPrepared: false, canSend: false,
    });
    const report = JSON.stringify(body.sourceCheck);
    for (const privateField of [session?.user.id, "<main>", '"email"', '"recipient"', '"session"']) {
      expect(report).not.toContain(privateField);
    }
    expect(body).not.toHaveProperty("draft");
    expect(body).not.toHaveProperty("recipient");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([factUrl, companyUrl]);
    for (const url of [factUrl, companyUrl]) {
      expect(fetcher).toHaveBeenCalledWith(url, {
        method: "GET", redirect: "error", cache: "no-store", credentials: "omit",
        signal: expect.any(AbortSignal), headers: { Accept: "text/html" },
      });
    }
  });

  it("rejects redirected documentation and labels changed evidence unsupported", async () => {
    const changed = factsHtml.replace("long-running", "short-lived");
    const redirect = document(factsHtml);
    Object.defineProperty(redirect, "url", { value: "https://example.invalid/copied-document" });
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => url === factUrl ? redirect : document(companyHtml)));
    expect((await (await request({ id: target })).json()).result.data).toEqual({ state: "unavailable" });
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => document(url === factUrl ? changed : companyHtml)));
    expect((await (await request({ id: target })).json()).result.data).toEqual({ state: "unsupported" });
  });

  it("does not invent a careers channel when the optional official page fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => {
      if (url === factUrl) return document(factsHtml);
      throw new Error("Fixture network failure");
    }));
    expect((await (await request({ id: target })).json()).result.data).toMatchObject({
      state: "available", channel: null, canSend: false,
      sourceCheck: { companySource: { status: "not-checked", url: companyUrl }, careersLink: null },
    });
  });

  it("distinguishes a checked page with an unconfirmed link from a transport failure", async () => {
    const changed = companyHtml.replace(">Join our Team<", ">Corporate information<");
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => document(url === factUrl ? factsHtml : changed)));
    const report = (await (await request({ id: target })).json()).result.data.sourceCheck;
    expect(report.companySource).toEqual({
      status: "careers-link-unconfirmed", url: companyUrl,
      responseSha256: createHash("sha256").update(changed).digest("hex"),
    });
    expect(report.careersLink).toBeNull();
  });
});
