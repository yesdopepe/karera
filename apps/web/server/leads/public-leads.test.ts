import { describe, expect, it, vi } from "vitest";
import { makePublicLeadFinder } from "./public-leads";

const greenhouse = (id = 17, location: string | null = "Remote, Canada", title = "Data Engineer") => ({
  id, title, location: location === null ? {} : { name: location },
  absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/${id}?utm_source=demo#title`,
});
const leverId = "d1ed13ca-ebb1-4cbc-8277-8e849d69b522";
const lever = {
  id: leverId,
  text: "Data Engineer",
  categories: { location: "Remote", allLocations: ["Remote", "İstanbul, Türkiye"] },
  hostedUrl: `https://jobs.lever.co/getmidas/${leverId}`,
  applyUrl: `https://jobs.lever.co/getmidas/${leverId}/apply`,
};
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

function fake(greenhouseBody: unknown, leverBody: unknown) {
  return vi.fn<typeof fetch>(async (input) => json(String(input).startsWith("https://boards-api.greenhouse.io/")
    ? greenhouseBody : String(input).includes("/getmidas?") ? leverBody : []));
}

describe("public job discovery", () => {
  it("normalizes both public feeds and returns only validated source and posting links", async () => {
    const fetcher = fake({ jobs: [greenhouse(), greenhouse(), greenhouse(18, null)] }, [lever]);
    const result = await makePublicLeadFinder(fetcher)({ keyword: "DATA engineer", location: "" });
    expect(result.sources.map(({ status }) => status)).toEqual(["ok", "ok", "ok"]);
    expect(result.jobs).toEqual([
      { id: "greenhouse:gitlab:17", company: "GitLab", title: "Data Engineer", location: "Remote, Canada",
        provider: "Greenhouse", url: "https://job-boards.greenhouse.io/gitlab/jobs/17" },
      { id: `lever:getmidas:${leverId}`, company: "Midas", title: "Data Engineer", location: "Remote; İstanbul, Türkiye",
        provider: "Lever", url: `https://jobs.lever.co/getmidas/${leverId}` },
      { id: "greenhouse:gitlab:18", company: "GitLab", title: "Data Engineer", location: null,
        provider: "Greenhouse", url: "https://job-boards.greenhouse.io/gitlab/jobs/18" },
    ]);
    expect(new Date(result.checkedAt).toISOString()).toBe(result.checkedAt);
  });

  it("filters posted location only and sends none of the user's search terms to providers", async () => {
    const fetcher = fake({ jobs: [greenhouse(), greenhouse(18, "Remote"), greenhouse(19, null)] }, [lever]);
    const result = await makePublicLeadFinder(fetcher)({ keyword: "Data", location: "Turkey" });
    expect(result.jobs.map((item) => item.company)).toEqual(["Midas"]);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs",
      "https://api.lever.co/v0/postings/getmidas?mode=json&limit=501",
      "https://api.lever.co/v0/postings/commencis?mode=json&limit=501",
    ]);
    for (const [, options] of fetcher.mock.calls) {
      expect(options).toMatchObject({ method: "GET", redirect: "error", next: { revalidate: 300 } });
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(options?.body).toBeUndefined();
    }
  });

  it("distinguishes successful empty results from a failed source", async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes("/getmidas?")) throw new Error("provider timed out");
      return json(String(url).includes("greenhouse") ? { jobs: [] } : []);
    });
    const result = await makePublicLeadFinder(fetcher)({ keyword: "", location: "" });
    expect(result.jobs).toEqual([]);
    expect(result.sources.map(({ status }) => status)).toEqual(["ok", "unavailable", "ok"]);
  });

  it("ignores URLs for unrelated domains, boards, or posting IDs and keeps valid neighbors", async () => {
    const result = await makePublicLeadFinder(fake({ jobs: [
      greenhouse(),
      { ...greenhouse(18), absolute_url: "https://example.org/gitlab/jobs/18" },
      { ...greenhouse(19), absolute_url: "https://job-boards.greenhouse.io/other/jobs/19" },
      { ...greenhouse(20), absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/99" },
    ] }, [{ ...lever, hostedUrl: lever.applyUrl }]))({ keyword: "", location: "" });
    expect(result.jobs.map((item) => item.id)).toEqual(["greenhouse:gitlab:17"]);
    expect(result.sources.map(({ status }) => status)).toEqual(["ok", "unavailable", "ok"]);
  });

  it("rejects truncated or oversized feeds without hiding jobs from a healthy source", async () => {
    const result = await makePublicLeadFinder(fake({ jobs: [greenhouse()], meta: { total: 2 } }, [lever]))({ keyword: "", location: "" });
    expect(result.jobs.map((item) => item.company)).toEqual(["Midas"]);
    expect(result.sources.map(({ status }) => status)).toEqual(["unavailable", "ok", "ok"]);
    const large = vi.fn<typeof fetch>(async (input) => String(input).includes("greenhouse")
      ? json({ jobs: [] }) : new Response("[]", { headers: { "Content-Type": "application/json", "Content-Length": "3000000" } }));
    expect((await makePublicLeadFinder(large)({ keyword: "", location: "" })).sources[1].status).toBe("unavailable");
  });

  it("bounds results and does not hide the smaller source behind a long first board", async () => {
    const jobs = Array.from({ length: 45 }, (_, index) => greenhouse(index + 1));
    const result = await makePublicLeadFinder(fake({ jobs }, [lever]))({ keyword: "", location: "" });
    expect(result.jobs).toHaveLength(30);
    expect(result.jobs[1].company).toBe("Midas");
  });
});
