import { describe, expect, it } from "vitest";
import { applicationPreviewHref, MAX_SEARCH_LENGTH, officialBoardHref, parseLeadSearch, sourceStatus } from "./search-state";

describe("job leads search", () => {
  it("runs only when explicitly submitted and caps query values", () => {
    expect(parseLeadSearch({ keyword: " data engineer " })).toEqual({
      submitted: false, keyword: "data engineer", location: "",
    });
    expect(parseLeadSearch({ search: "1", keyword: "A".repeat(500), location: ["Remote", "Europe"] })).toEqual({
      submitted: true, keyword: "A".repeat(MAX_SEARCH_LENGTH), location: "",
    });
    expect(parseLeadSearch({ search: ["1", "2"] }).submitted).toBe(false);
  });

  it("distinguishes partial and total failures from checked boards", () => {
    expect(sourceStatus([])).toBe("unavailable");
    expect(sourceStatus([{ status: "unavailable" }])).toBe("unavailable");
    expect(sourceStatus([{ status: "ok" }, { status: "unavailable" }])).toBe("partial");
    expect(sourceStatus([{ status: "ok" }])).toBe("complete");
  });

  it("links only to HTTPS public job boards", () => {
    expect(officialBoardHref("https://job-boards.greenhouse.io/gitlab/jobs/123")).toBeTruthy();
    expect(officialBoardHref("https://jobs.lever.co/example/abc")).toBeTruthy();
    expect(officialBoardHref("https://job-boards.greenhouse.io.example.com/job")).toBeNull();
    expect(officialBoardHref("https://login:secret@jobs.lever.co/example")).toBeNull();
    expect(officialBoardHref("http://jobs.lever.co/example")).toBeNull();
  });
});

it("offers live preview only for a matching typed GitLab job", () => {
  const job = { id: "greenhouse:gitlab:123", provider: "Greenhouse", url: "https://job-boards.greenhouse.io/gitlab/jobs/123" };
  expect(applicationPreviewHref(job)).toBe("/account/application-preview/greenhouse/123");
  expect(applicationPreviewHref({ ...job, provider: "Lever" })).toBeNull();
  expect(applicationPreviewHref({ ...job, url: job.url.replace("/123", "/456") })).toBeNull();
  expect(applicationPreviewHref({ ...job, id: "greenhouse:other:123" })).toBeNull();
  expect(applicationPreviewHref({ ...job, url: "https://example.com/gitlab/jobs/123" })).toBeNull();
});
