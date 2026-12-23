import { describe, expect, it, vi } from "vitest";

import { SafeFetchError, type SafeFetch } from "../security/safe-fetch";
import { readBoard, readBoardCompany } from "./feed";
import { htmlToText } from "./html-text";
import { postingText } from "./posting";

const lever = { provider: "lever", region: "global", slug: "acme", company: "Acme" } as const;
const greenhouse = { ...lever, provider: "greenhouse" } as const;
const id = "8b1f0c1e-1111-4222-8333-0123456789ab";
const reply = (body: unknown): SafeFetch => vi.fn(async (url: string) => ({
  url, status: 200, contentType: "application/json", text: typeof body === "string" ? body : JSON.stringify(body), sha256: "0", fetchedAt: "2026-12-24T10:00:00.000Z",
}));
const ok = async (...args: Parameters<typeof readBoard>) => {
  const feed = await readBoard(...args);
  if (feed.status !== "ok") throw new Error("Expected a usable feed");
  return feed;
};

describe("public feeds", () => {
  it("keeps the whole Lever posting, not only its opening", async () => {
    const feed = await ok(lever, reply([{
      id, text: "Data  Engineer", hostedUrl: "https://evil.example/", createdAt: Date.UTC(2026, 8, 20), workplaceType: "hybrid",
      categories: { location: "Istanbul", allLocations: ["Istanbul", "Ankara"], team: "Data", commitment: "Full-time" },
      descriptionPlain: "About us", lists: [{ text: "Requirements", content: "<li>SQL</li><li>Python</li>" }], additionalPlain: "Benefits",
    }]));
    const [posting] = feed.postings;
    expect(posting).toMatchObject({ sourceJobId: "acme:" + id, url: `https://jobs.lever.co/acme/${id}`, postedAt: "2026-09-20T00:00:00.000Z" });
    expect(posting!.content.location).toBe("Istanbul; Ankara");
    const text = postingText(posting!.content);
    for (const part of ["Title: Data Engineer", "Workplace: hybrid", "About us", "Requirements\n- SQL", "- Python", "Benefits"]) expect(text).toContain(part);
  });

  it("decodes Greenhouse markup and drops scripts and tracking", async () => {
    const row = {
      id: 42, title: "Engineer", location: { name: "Berlin" }, departments: [{ name: "Data" }], first_published: "2026-12-01T00:00:00Z",
      absolute_url: "http://careers.acme.com/jobs/?gh_jid=42&utm_source=x#apply",
      content: "&lt;p&gt;Build &amp;amp; run&lt;/p&gt;&lt;script&gt;steal()&lt;/script&gt;&lt;ul&gt;&lt;li&gt;&lt;p&gt;Go&lt;/p&gt;&lt;/li&gt;&lt;/ul&gt;",
    };
    const feed = await ok(greenhouse, reply({ jobs: [row], meta: { total: 1 } }));
    expect(feed.postings[0]!.url).toBe("https://careers.acme.com/jobs/?gh_jid=42");
    expect(feed.postings[0]!.content.description).toBe("Build & run\n\n- Go");
  });

  it("gives an unchanged posting the same fingerprint when only provider dates move", async () => {
    const row = { id: 42, title: "Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/42", updated_at: "2026-12-01T00:00:00Z" };
    const [first, second, edited] = await Promise.all([row, { ...row, updated_at: "2026-12-09T00:00:00Z" }, { ...row, title: "Senior Engineer" }]
      .map(async (item) => (await ok(greenhouse, reply({ jobs: [item] }))).postings[0]!.contentHash));
    expect(second).toBe(first);
    expect(edited).not.toBe(first);
  });

  it("reports unusable rows as listed, so their jobs are not closed", async () => {
    const other = id.replace("8b", "9c");
    const feed = await ok(lever, reply([{ id, text: "Engineer" }, { id: other, text: "" }, { id: "nope" }]));
    expect(feed.postings).toHaveLength(1);
    expect(feed.listedIds).toEqual(["acme:" + id, "acme:" + other]);
    expect(feed.rejected).toBe(2);
  });

  it.each([
    ["a cut-off list", { jobs: [{ id: 1, title: "A", absolute_url: "https://a.example.com/1" }], meta: { total: 9 } }],
    ["a changed format", { postings: [] }], ["broken JSON", "{"], ["rows without ids", { jobs: [{ title: "A" }] }],
  ])("treats %s as unavailable", async (_name, body) => {
    expect((await readBoard(greenhouse, reply(body))).status).toBe("unavailable");
  });

  it("tells a missing board from an outage", async () => {
    const failing = (error: Error): SafeFetch => async () => { throw error; };
    expect((await readBoard(lever, failing(new SafeFetchError("http_error", 404)))).status).toBe("not_found");
    expect((await readBoard(lever, failing(new SafeFetchError("http_error", 503)))).status).toBe("unavailable");
    expect((await readBoard(lever, failing(new SafeFetchError("timeout")))).status).toBe("unavailable");
    expect(await readBoardCompany({ ...lever, slug: "woven-by-toyota" }, failing(new SafeFetchError("timeout")))).toBe("Woven By Toyota");
  });

  it("only contacts the two providers", async () => {
    const read = reply([]);
    await readBoard({ ...lever, region: "eu" }, read);
    const [url, options] = vi.mocked(read).mock.calls[0]!;
    expect(url).toBe("https://api.eu.lever.co/v0/postings/acme?mode=json");
    expect(options!.allowHost!("api.eu.lever.co")).toBe(true);
    expect(options!.allowHost!("internal.example.com")).toBe(false);
  });

  it("reads deeply nested markup without overflowing", () => {
    expect(htmlToText("<div>".repeat(20_000) + "deep" + "</div>".repeat(20_000))).toBe("deep");
  });
});
