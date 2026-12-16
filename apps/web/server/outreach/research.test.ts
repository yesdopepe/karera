import { describe, expect, it, vi } from "vitest";

import { gatherIkasResearch, gatherReviewedCompanyPreview, readOfficialSource, researchInput } from "./research";
import { companyHtml, factUrl, factsHtml, target } from "./test-fixtures/reviewed-docker-html";

const apiUrl = "https://ikas.dev/docs/api/getting-started/authentication";
const aboutUrl = "https://ikas.com/tr/hakkimizda";
export const htmlApi = "<main><article><p>ikas provides API's to make it possible for customers to create their custom integrations with <b>Private Apps</b>.</p><code>curl --request POST 'https://api.myikas.com/api/v1/admin/graphql'</code></article></main>";
export const htmlAbout = '<footer><a href="https://ikas.hrpanda.co/tr">Kariyer</a></footer>';
const html = (body: string, init: ResponseInit = {}) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" }, ...init });

describe("official company research uses static sources and never emits a sendable contact", () => {
  it("captures only narrow prereviewed facts and a browse-only link", async () => {
    const get = vi.fn(async (url: unknown) => html(url === apiUrl ? htmlApi : htmlAbout));
    const result = await gatherIkasResearch({ claim: "documented-api", tone: "concise" }, get as typeof fetch);
    expect(result).toMatchObject({
      state: "available",
      factCapture: { url: apiUrl, content: "ikas provides API's to make it possible for customers to create their custom integrations with Private Apps.\n--request POST 'https://api.myikas.com/api/v1/admin/graphql'" },
      channel: {
        verification: "linked-from-official-site", confidence: "high", sourceUrl: aboutUrl,
        url: "https://ikas.hrpanda.co/tr", email: null, canSend: false,
      },
    });
    expect(get.mock.calls).toMatchObject([[apiUrl, {
      method: "GET", redirect: "error", credentials: "omit",
    }], [aboutUrl, {
      method: "GET", redirect: "error", credentials: "omit",
    }]]);
  });

  it("blocks unsupported claims without fetching, and rejects arbitrary source or recipient inputs", async () => {
    const get = vi.fn();
    expect(await gatherIkasResearch({ claim: "hiring-claim", tone: "warm" }, get as typeof fetch)).toEqual({ state: "unsupported" });
    expect(get).not.toHaveBeenCalled();
    expect(researchInput.safeParse({ claim: "documented-api", tone: "warm", url: apiUrl }).success).toBe(false);
    expect(researchInput.safeParse({ claim: "documented-api", tone: "warm", recipient: "test@example.invalid" }).success).toBe(false);
  });

  it("ignores evidence hidden in scripts and unsupported contact storefronts", async () => {
    const hidden = vi.fn(async () => html("<article><script>custom integrations with Private Apps /api/v1/admin/graphql</script></article>"));
    expect(await readOfficialSource("api-docs", hidden as typeof fetch)).toEqual({ state: "unsupported" });
    const get = vi.fn(async (url: unknown) => html(url === apiUrl
      ? htmlApi : '<footer><a href="https://outside.example.invalid/">Kariyer</a><a href="https://ikas.hrpanda.co/tr">Not a careers label</a></footer>'));
    expect(await gatherIkasResearch({ claim: "documented-api", tone: "concise" }, get as typeof fetch)).toMatchObject({
      state: "available", channel: null, channelCapture: null,
    });
  });

  it.each([
    htmlAbout.replace("<footer>", "<footer inert>"),
    htmlAbout.replace("<a ", '<a aria-hidden="TRUE" '),
    htmlAbout.replace("<a ", '<a style="display: none" '),
    '<div style="visibility: hidden">' + htmlAbout + "</div>",
    htmlAbout.replace("<a ", '<a aria-disabled="true" '),
    htmlAbout.replace("<a ", '<a aria-label="Sales" '),
    htmlAbout.replace("<a ", "<a download "),
    htmlAbout.replace("Kariyer", "<span inert>Kariyer</span>"),
    htmlAbout.replace("Kariyer", 'Kariyer <span aria-disabled="true">Kapalı</span>'),
    htmlAbout.replace("Kariyer", "Kariyer <span inert>Kapalı</span>"),
    htmlAbout.replace("Kariyer", 'Kariyer <span aria-hidden="true">Kapalı</span>'),
    htmlAbout.replace("</footer>", '<a aria-label="Kariyer" href="https://outside.example.invalid/">Sales</a></footer>'),
    htmlAbout.replace("<a ", '<a aria-labelledby="other" '),
    htmlAbout.replace("</footer>", '<a href="https://outside.example.invalid/">Kariyer</a></footer>'),
    htmlAbout + '<footer><a href="https://outside.example.invalid/">Kariyer</a></footer>',
  ])("keeps the company evidence but omits an unconfirmed careers link (%#)", async (body) => {
    const get = vi.fn(async (url: unknown) => html(url === apiUrl ? htmlApi : body));
    const result = await gatherIkasResearch({ claim: "documented-api", tone: "concise" }, get as typeof fetch);
    expect(result).toMatchObject({
      state: "available", factCapture: { url: apiUrl }, channel: null, channelCapture: null,
    });
    expect(get.mock.calls.map(([url]) => url)).toEqual([apiUrl, aboutUrl]);
  });

  it("keeps a visible, consistently labelled careers link despite hidden text and an inert alternate", async () => {
    const body = htmlAbout.replace("<a ", '<a aria-label="Kariyer" ')
      .replace("Kariyer</a>", "Kariyer <span hidden>Kapalı</span></a>")
      .replace("</footer>", '<div inert><a href="https://outside.example.invalid/">Kariyer</a></div></footer>');
    const get = vi.fn(async (url: unknown) => html(url === apiUrl ? htmlApi : body));
    expect(await gatherIkasResearch({ claim: "documented-api", tone: "concise" }, get as typeof fetch))
      .toMatchObject({ state: "available", channel: { url: "https://ikas.hrpanda.co/tr", email: null, canSend: false } });
  });

  it.each([
    ["api-docs", "<p>We no longer support custom integrations with Private Apps.</p><p>The /api/v1/admin/graphql endpoint has been retired.</p>"],
    ["api-docs", htmlApi.replace("create their", "stop using")],
    ["api-docs", htmlApi.replace("api.myikas.com", "outside.example.invalid")],
    ["api-docs", htmlApi.replace("graphql'", "graphql-retired'")],
    ["api-docs", htmlApi.replace("</article>", "<p>We no longer support custom integrations with Private Apps.</p></article>")],
    ["api-docs", htmlApi.replace("</article>", "<p>The /api/v1/admin/graphql endpoint has been retired.</p></article>")],
    ["api-docs", htmlApi.replace("</p>", " This feature is no longer available.</p>")],
    ["api-docs", htmlApi.replace("</article>", "<p>Do not use /api/v1/admin/graphql.</p></article>")],
    ["api-docs", htmlApi.replace("graphql'", "graphql'foo")],
    ["api-docs", htmlApi.replace("curl", "# curl")],
    ["api-docs", htmlApi.replace("<code>", "<del><code>").replace("</code>", "</code></del>")],
    ["theme-docs", "<p>Themes are the building block of ikas storefronts.</p><p>This version of the docs is not only for early access and beta testers.</p>"],
  ] as const)("rejects unsupported context around %s anchors (%#)", async (id, body) => {
    const get = async () => html(body.startsWith("<main>") ? body : "<article>" + body + "</article>");
    expect(await readOfficialSource(id, get)).toEqual({ state: "unsupported" });
  });

  const range = `bytes 0-${htmlApi.length - 1}/${htmlApi.length + 100}`;
  it.each([
    [206, { "content-range": range }],
    [206, {}],
    [200, { "content-range": range }],
  ] as const)("withholds evidence from partial documentation despite matching excerpts (%#)", async (status, headers) => {
    const get = async (url: unknown) => url === apiUrl
      ? html(htmlApi, { status, headers: { "content-type": "text/html", ...headers } })
      : html(htmlAbout);
    expect(await gatherIkasResearch({ claim: "documented-api", tone: "warm" }, get)).toEqual({ state: "unavailable" });
  });

  it("keeps complete facts but never verifies a careers link from a partial company page", async () => {
    const get = async (url: unknown) => url === factUrl
      ? html(factsHtml, { headers: { "content-type": "text/html", "accept-ranges": "bytes" } })
      : html(companyHtml, { status: 206 });
    expect(await gatherReviewedCompanyPreview(target, get)).toMatchObject({
      state: "available", channel: null, canSend: false,
      sourceCheck: { careersLink: null, companySource: { status: "not-checked" } },
    });
  });

  it("fails closed on status, media type, byte limit and transport failures", async () => {
    const responses = [
      () => html(htmlApi, { status: 503 }),
      () => html(htmlApi, { headers: { "content-type": "application/json" } }),
      () => html(htmlApi, { headers: { "content-type": "text/html", "content-length": "750001" } }),
      () => html("<article>" + " ".repeat(750_001) + "</article>"),
      () => { throw new Error("untrusted transport details"); },
    ];
    for (const makeResponse of responses) {
      const get = vi.fn(async () => makeResponse());
      expect(await readOfficialSource("api-docs", get as typeof fetch)).toEqual({ state: "unavailable" });
    }
  });

  it("retains different byte digests while irrelevant HTML does not change versioned support", async () => {
    const old = await readOfficialSource("api-docs", (async () => html(htmlApi)) as typeof fetch);
    const edit = await readOfficialSource("api-docs", (async () => html("<!-- unrelated -->" + htmlApi)) as typeof fetch);
    if (old.state !== "available" || edit.state !== "available") throw new Error("expected two captures");
    expect(old.capture.contentHash).toBe(edit.capture.contentHash);
    expect(old.capture.responseHash).not.toBe(edit.capture.responseHash);
    expect(old.capture.chunks).toEqual(edit.capture.chunks);
  });
});
