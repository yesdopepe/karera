import { describe, expect, it } from "vitest";

import { parsePostingUrl, postingFromJob, postingUrls, readPosting, sourceJobId } from "./posting";
import type { SafeFetch } from "../security/safe-fetch";

const lever = "0e0cf60a-07b7-43d8-a591-369dcbbf9154";

describe("job links", () => {
  it.each([
    ["https://job-boards.greenhouse.io/acme/jobs/123?gh_src=x#app", "greenhouse", "global", "acme:123"],
    ["boards.greenhouse.io/Acme/jobs/123", "greenhouse", "global", "acme:123"],
    ["https://boards.greenhouse.io/embed/job_app?for=acme&token=123", "greenhouse", "global", "acme:123"],
    [`https://jobs.lever.co/acme-labs/${lever}/apply`, "lever", "global", "acme-labs:" + lever],
    [`https://jobs.eu.lever.co/acme/${lever}`, "lever", "eu", "acme:" + lever],
    // Lever treats AIFund and aifund as different boards.
    [`https://jobs.lever.co/AIFund/${lever}`, "lever", "global", "AIFund:" + lever],
  ])("reads %s", (link, provider, region, id) => {
    const posting = parsePostingUrl(link)!;
    expect(posting).toMatchObject({ provider, region });
    expect(sourceJobId(posting)).toBe(id);
    // A saved job leads back to the same form.
    expect(postingFromJob({ source: provider, sourceJobId: id, canonicalUrl: postingUrls(posting).posting })).toEqual(posting);
  });

  it.each([
    "https://job-boards.greenhouse.io.example.com/acme/jobs/123", "https://example.com/?u=https://jobs.lever.co/acme/" + lever,
    "https://user:pw@jobs.lever.co/acme/" + lever, "https://jobs.lever.co:8443/acme/" + lever, "https://jobs.lever.co/acme",
    "https://job-boards.greenhouse.io/acme/jobs/123abc", "https://job-boards.greenhouse.io/..%2fadmin/jobs/1", "javascript:alert(1)", "",
  ])("refuses %s", (link) => expect(parsePostingUrl(link)).toBeNull());

  it("asks only the provider's own job API and keeps plain text", async () => {
    const asked: string[] = [];
    const fetchDocument = ((url: string, options: { allowHost: (host: string) => boolean }) => {
      asked.push(url);
      expect(options.allowHost("example.com")).toBe(false);
      return Promise.resolve({ text: JSON.stringify({ title: "Data\u200b Engineer", company_name: "Acme", location: { name: "Istanbul" }, content: "&lt;p&gt;Hello &amp;amp; hi&lt;/p&gt;&lt;script&gt;x()&lt;/script&gt;" }) });
    }) as unknown as SafeFetch;
    const details = await readPosting({ provider: "greenhouse", region: "global", board: "acme", id: "1" }, fetchDocument);
    expect(asked).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs/1"]);
    expect(details).toMatchObject({ company: "Acme", location: "Istanbul", description: "Hello & hi" });
  });
});
