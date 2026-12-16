import { describe, expect, it } from "vitest";
import { applicationPreviewHref, MAX_SEARCH_LENGTH, leverApplicationPreviewHref, officialBoardHref, parseLeadSearch, shouldPrefillLeadSearch, sourceStatus, workspaceApplicationReviewHref } from "./search-state";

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

  it("uses private defaults only on explicit opt-in without an existing query", () => {
    expect(shouldPrefillLeadSearch({ review: "leads", prefill: "1" })).toBe(true);
    expect(parseLeadSearch({ review: "leads", prefill: "1" }).submitted).toBe(false);
    for (const params of [
      {}, { prefill: "0" }, { prefill: ["1", "1"] },
      { prefill: "1", search: "1" }, { prefill: "1", search: "" },
      { prefill: "1", keyword: "manual" }, { prefill: "1", location: "" },
      { prefill: "1", keyword: ["first", "second"] },
    ]) expect(shouldPrefillLeadSearch(params)).toBe(false);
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

it("offers the generic Lever checklist only for matching supported listings", () => {
  const id = "a373385d-09ca-46b0-a23e-4a6044956fdd";
  const job = { id: `lever:getmidas:${id}`, provider: "Lever", url: `https://jobs.lever.co/getmidas/${id}` };
  expect(leverApplicationPreviewHref(job)).toBe(`/account/application-preview/lever/getmidas/${id}`);
  expect(applicationPreviewHref(job)).toBeNull();
  expect(leverApplicationPreviewHref({ ...job, id: job.id + ":more" })).toBeNull();
  expect(leverApplicationPreviewHref({ ...job, id: job.id.replace("getmidas", "another") })).toBeNull();
  expect(leverApplicationPreviewHref({ ...job, url: job.url + "/apply" })).toBeNull();
  expect(leverApplicationPreviewHref({ ...job, url: job.url.replace("/getmidas/", "/commencis/") })).toBeNull();
  expect(leverApplicationPreviewHref({ ...job, url: job.url.replace("jobs.lever.co", "example.invalid") })).toBeNull();
});

it("opens scoped Greenhouse and Lever search results inline and carries bounded return filters", () => {
  const gh = { id: "greenhouse:gitlab:123", provider: "Greenhouse", url: "https://job-boards.greenhouse.io/gitlab/jobs/123" };
  const id = "a373385d-09ca-46b0-a23e-4a6044956fdd";
  const lever = { id: `lever:getmidas:${id}`, provider: "Lever", url: `https://jobs.lever.co/getmidas/${id}` };
  const filters = { keyword: " data & engineering ", location: " Remote " };
  expect(workspaceApplicationReviewHref(gh, filters)).toBe(
    "/account/assistant?review=application&job=123&search=1&keyword=data+%26+engineering&location=Remote&inline=1",
  );
  expect(workspaceApplicationReviewHref(lever, { keyword: "", location: "" })).toBe(
    `/account/assistant?review=application&board=getmidas&job=${id}&search=1&inline=1`,
  );
  expect(workspaceApplicationReviewHref(lever, filters)).toBe(
    `/account/assistant?review=application&board=getmidas&job=${id}&search=1&keyword=data+%26+engineering&location=Remote&inline=1`,
  );
  expect(workspaceApplicationReviewHref({ ...gh, url: gh.url.replace("/123", "/456") }, filters)).toBeNull();
  expect(workspaceApplicationReviewHref({ ...lever, url: lever.url.replace("/getmidas/", "/commencis/") }, filters)).toBeNull();
  const search = new URL(workspaceApplicationReviewHref(gh, { keyword: "A".repeat(500), location: "" })!, "https://example.invalid");
  expect(search.searchParams.get("keyword")).toHaveLength(MAX_SEARCH_LENGTH);
});
