import { expect, it, vi } from "vitest";
import { readJobRankingSources } from "./job-ranking-public";
import type { JobBatch } from "../leads/job-corpus";
import type { findPublicLeads } from "../leads/public-leads";

const prefs = { role: "Data Engineer", location: "İstanbul", workMode: "hybrid" as const };
const source = {
  provider: "Greenhouse" as const, board: "gitlab", company: "Fixture", status: "ok" as const,
  endpoint: "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs",
  accepted: 1, rejectedRows: 0, url: "https://job-boards.greenhouse.io/gitlab",
};
const listing = {
  id: "greenhouse:gitlab:123", provider: source.provider, url: source.url + "/jobs/123", title: "Data Engineer",
  company: "Fixture", location: "İstanbul",
};
const observedAt = "2026-12-17T00:00:00.000Z";
const filtered: typeof findPublicLeads = vi.fn(async () => ({ jobs: [listing], sources: [source], checkedAt: observedAt }));
const job: JobBatch["jobs"][number] = {
  ...listing, board: source.board, externalId: "123", sourceEndpoint: source.endpoint,
  contentSha256: "e".repeat(64), fetchedAt: observedAt,
  content: { ...listing, workplaceType: null, description: null, department: null, team: null, commitment: null },
};

it("joins exactly the current public listing and preserves unknown metadata", async () => {
  const found = await readJobRankingSources(prefs, { filtered, content: async () => ({ jobs: [job], sources: [source] }) });
  expect(filtered).toHaveBeenCalledWith({ keyword: "Data Engineer", location: "İstanbul hybrid" });
  expect(found).toEqual({ status: "found", partial: false, listings: [{
    ...listing, description: null, workplace: null, sourceVersion: job.contentSha256, observedAt,
  }] });
});
it("drops stale cached postings and cross-posting evidence rather than filling with metadata", async () => {
  for (const jobs of [[], [{ ...job, url: source.url + "/jobs/124" }],
    [{ ...job, content: { ...job.content, title: "A different role" } }]]) {
    expect(await readJobRankingSources(prefs, { filtered, content: async () => ({ jobs, sources: [source] }) }))
      .toEqual({ status: "sources-unavailable" });
  }
});
