import { describe, expect, it } from "vitest";

import { boardEndpoint, parseBoardUrl, seedBoards } from "./boards";

describe("board links", () => {
  it.each([
    ["https://job-boards.greenhouse.io/adyen", { provider: "greenhouse", region: "global", slug: "adyen" }],
    ["https://boards.greenhouse.io/figma/jobs/123?gh_jid=123", { provider: "greenhouse", region: "global", slug: "figma" }],
    ["https://job-boards.eu.greenhouse.io/jetbrains", { provider: "greenhouse", region: "global", slug: "jetbrains" }],
    ["https://boards.greenhouse.io/embed/job_board?for=Acme&b=1", { provider: "greenhouse", region: "global", slug: "acme" }],
    ["https://boards-api.greenhouse.io/v1/boards/acme/jobs", { provider: "greenhouse", region: "global", slug: "acme" }],
    [" jobs.lever.co/getmidas/ ", { provider: "lever", region: "global", slug: "getmidas" }],
    ["https://jobs.lever.co/AIFund", { provider: "lever", region: "global", slug: "AIFund" }],
    ["https://jobs.eu.lever.co/acme/8b1f0c1e-0000-4000-8000-000000000000/apply", { provider: "lever", region: "eu", slug: "acme" }],
  ])("reads %s", (url, expected) => expect(parseBoardUrl(url)).toEqual(expected));

  it.each([
    "https://jobs.lever.co.evil.example/acme", "https://evil.example/jobs.lever.co/acme", "https://jobs.lever.co/",
    "https://user:pass@jobs.lever.co/acme", "https://jobs.lever.co:8443/acme", "https://jobs.lever.co/a%2F..%2Fb",
    "https://boards.greenhouse.io/embed/job_board", "javascript:alert(1)", "", "http://169.254.169.254/latest",
  ])("refuses %s", (url) => expect(parseBoardUrl(url)).toBeNull());

  it("has a distinct endpoint for every default board", () => {
    const endpoints = seedBoards.map(boardEndpoint);
    expect(new Set(endpoints).size).toBe(endpoints.length);
    expect(seedBoards.every((board) => parseBoardUrl(board.provider === "lever" ? "jobs.lever.co/" + board.slug : "boards.greenhouse.io/" + board.slug)?.slug === board.slug)).toBe(true);
  });
});
