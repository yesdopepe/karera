import { describe, expect, it } from "vitest";

import { assistantWorkspaceHref, isGreenhouseWorkspaceJob, leadWorkspaceHref, workspaceHref } from "./workspace-href";

describe("assistant workspace handoffs", () => {
  it("opens search preferences in the existing workspace pane", () => {
    expect(workspaceHref("preferences")).toBe("/account/assistant?review=preferences#career-review");
  });

  it("reuses the existing allowed review destinations", () => {
    expect(assistantWorkspaceHref("/account/outreach")).toBe("/account/assistant?review=outreach#career-review");
    expect(assistantWorkspaceHref("/account/application-preview/profile")).toBe("/account/assistant?review=profile#career-review");
    expect(assistantWorkspaceHref("/account/application-preview")).toBe("/account/applications");
  });

  it("opens an application link from the chat in the applications page", () => {
    const id = "5934d4a2-14d7-4056-a336-b470b60df581";
    const target = (href: string) => new URL(assistantWorkspaceHref(href), "https://example.invalid");
    const greenhouse = target("/account/application-preview/greenhouse/6543219874");
    expect(greenhouse.pathname).toBe("/account/applications");
    expect(greenhouse.searchParams.get("url")).toBe("https://job-boards.greenhouse.io/gitlab/jobs/6543219874");
    expect(target(`/account/application-preview/lever/getmidas/${id}`).searchParams.get("url")).toBe(`https://jobs.lever.co/getmidas/${id}`);
    for (const suffix of ["greenhouse/01", "greenhouse/1?job=2", "greenhouse/https://example.com", `lever/getmidas/${id}/apply`, `lever/../${id}`, "lever/getmidas/123"]) {
      const path = "/account/application-preview/" + suffix;
      expect(assistantWorkspaceHref(path)).toBe(path);
    }
  });

  it("keeps the submitted filters while dropping unrelated query parameters", () => {
    expect(assistantWorkspaceHref("/account/leads?search=1&keyword=Data+engineer&location=remote&review=outreach"))
      .toBe("/account/assistant?review=leads&search=1&keyword=Data+engineer&location=remote#career-review");
    expect(leadWorkspaceHref({ search: "1", keyword: ["ignored", "duplicate"], location: " Istanbul " }))
      .toBe("/account/assistant?review=leads&search=1&location=Istanbul#career-review");
    expect(leadWorkspaceHref({ search: "1", keyword: "a".repeat(150) }))
      .toBe(`/account/assistant?review=leads&search=1&keyword=${"a".repeat(100)}#career-review`);
  });

  it("does not mistake malformed posting IDs for supported jobs", () => {
    for (const id of ["", "01", "1234567890123456789", "1\n", "https://example.invalid/1"]) {
      expect(isGreenhouseWorkspaceJob(id)).toBe(false);
    }
  });
});
