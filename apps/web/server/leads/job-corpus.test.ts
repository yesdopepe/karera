import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { captureJobs, freezeBenchmark, sha256 } from "./job-corpus";

const fetchedAt = "2026-12-09T13:00:00.000Z";
const leverId = "ad3c723f-ab92-498e-9c7c-446c23107572";
const fixture = (id: number, title = "Integration Engineer") => ({
  id, title, location: { name: "" }, absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/" + id + "?x=tracker",
  departments: [{ name: "Infrastructure" }, { name: "Data Engineering" }], updated_at: "ignore-provider-time",
  content: "&lt;h2&gt;Build a platform&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Data &amp;amp; runtime&lt;/li&gt;&lt;/ul&gt;&lt;script&gt;HIDE&lt;/script&gt;",
});
const lever = { id: leverId, text: "Software Engineer", hostedUrl: "https://jobs.lever.co/getmidas/" + leverId, workplaceType: "hybrid",
  categories: { location: "Istanbul", allLocations: ["Türkiye", "Istanbul"], team: "Engineering", commitment: "Full-Time" },
  descriptionPlain: "Develop infrastructure\u200b services.", rawSecret: "NOT_RETAINED" };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
function fetcher(greenhouse: unknown[], midas: unknown[], fail = false) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (url.startsWith("https://boards-api.greenhouse.io/")) return json({ jobs: greenhouse });
    if (url.includes("/getmidas?")) return json(midas);
    return fail ? new Response("", { status: 503 }) : json([]);
  });
}
const clock = () => new Date(fetchedAt);

describe("public job ingestion", () => {
  it("makes only bounded public GETs and normalizes both ATS sources", async () => {
    const transport = fetcher([fixture(321)], [lever]);
    const batch = await captureJobs(transport, clock);
    expect(transport.mock.calls.map(([url]) => String(url))).toEqual([
      "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true",
      "https://api.lever.co/v0/postings/getmidas?mode=json&limit=501",
      "https://api.lever.co/v0/postings/commencis?mode=json&limit=501",
    ]);
    for (const [, options] of transport.mock.calls) expect(options).toMatchObject({ method: "GET", redirect: "error", cache: "no-store" });
    expect(batch.jobs[0]).toMatchObject({
      id: "greenhouse:gitlab:321", provider: "Greenhouse", externalId: "321", fetchedAt,
      url: "https://job-boards.greenhouse.io/gitlab/jobs/321", content: {
        location: null, description: "Build a platform Data & runtime", department: "Data Engineering; Infrastructure",
      },
    });
    expect(batch.jobs[1]).toMatchObject({ id: "lever:getmidas:" + leverId,
      content: { company: "Midas", title: "Software Engineer", department: null, location: "Istanbul; Türkiye",
        team: "Engineering", commitment: "Full-Time", workplaceType: "hybrid", description: "Develop infrastructure services." } });
    expect(JSON.stringify(batch)).not.toMatch(/tracker|HIDE|NOT_RETAINED|ignore-provider-time/);
  });

  it("quarantines ambiguous duplicates and invalid fields without dropping valid results", async () => {
    const batch = await captureJobs(fetcher([
      null, fixture(101), fixture(101, "Other title"), fixture(103),
      { ...fixture(104), absolute_url: "https://example.org/gitlab/jobs/104" }, fixture(105, ""),
    ], [{ ...lever, text: null }], true), clock);
    expect(batch.sources.map(({ status }) => status)).toEqual(["ok", "unavailable", "unavailable"]);
    expect(batch.sources[0]).toMatchObject({ accepted: 1, rejectedRows: 5 });
    expect(batch.jobs.map((job) => job.externalId)).toEqual(["103"]);
    expect(() => freezeBenchmark(batch)).toThrow(/unavailable/);
  });

  it("pins the audited public corpus separately from fresh provider responses", () => {
    const data = readFileSync(new URL("../../../../evaluation/q1/public-job-corpus.v1.json", import.meta.url), "utf8");
    const { manifestSha256, ...manifest } = JSON.parse(data) as ReturnType<typeof freezeBenchmark>;
    expect(manifestSha256).toBe("d22b4c862e6ae79be38e96a4ea2b094a6ad65d2f77cc0557aa31652b2057d3ab");
    expect(sha256(JSON.stringify(manifest))).toBe(manifestSha256);
    expect(manifest.jobs).toHaveLength(24);
    expect(new Set(manifest.jobs.map(({ id }) => id)).size).toBe(24);
    expect(manifest.sources.map((source) => source.status === "ok" && source.accepted)).toEqual([232, 19, 8]);
  });

  it("keeps fingerprints stable across refreshes, but changes them with normalized content", async () => {
    const original = await captureJobs(fetcher([fixture(51), fixture(52)], [lever]), clock);
    const reordered = await captureJobs(fetcher([fixture(52), { ...fixture(51), updated_at: "new" }], [lever]),
      () => new Date("2026-12-09T13:01:00.000Z"));
    const changed = await captureJobs(fetcher([fixture(51, "Another title"), fixture(52)], [lever]), clock);
    expect(reordered.jobs.map((j) => j.contentSha256)).toEqual(original.jobs.map((j) => j.contentSha256));
    expect(changed.jobs[0].contentSha256).not.toBe(original.jobs[0].contentSha256);
    const { manifestSha256, ...manifest } = freezeBenchmark(original, 1);
    expect(manifest.jobs).toHaveLength(2);
    expect(JSON.stringify(manifest)).not.toContain('"description"');
    expect(manifestSha256).toBe(sha256(JSON.stringify(manifest)));
    expect(freezeBenchmark({ ...original, jobs: original.jobs.slice().reverse() }, 1)).toEqual({ ...manifest, manifestSha256 });
  });
});
