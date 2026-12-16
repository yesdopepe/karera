import { describe, expect, it } from "vitest";

import { assistantWorkspaceHref, isGreenhouseWorkspaceJob, leadWorkspaceHref, workspaceHref } from "./workspace-href";

describe("assistant workspace handoffs", () => {
  it("opens search preferences in the existing workspace pane", () => {
    expect(workspaceHref("preferences")).toBe("/account/assistant?review=preferences#career-review");
  });

  it("reuses the existing allowed review destinations", () => {
    expect(assistantWorkspaceHref("/account/outreach")).toBe("/account/assistant?review=outreach#career-review");
    expect(assistantWorkspaceHref("/account/application-preview/profile")).toBe("/account/assistant?review=profile#career-review");
    expect(assistantWorkspaceHref("/account/application-preview/greenhouse/6543219874"))
      .toBe("/account/assistant?review=application&job=6543219874#career-review");
    const id = "5934d4a2-14d7-4056-a336-b470b60df581";
    expect(assistantWorkspaceHref(`/account/application-preview/lever/getmidas/${id}`))
      .toBe(`/account/assistant?review=application&board=getmidas&job=${id}#career-review`);
  });

  it("keeps only exact, supported application handoffs inline", () => {
    const options = { inlineApplication: true };
    expect(assistantWorkspaceHref("/account/application-preview/greenhouse/6543219874", options))
      .toBe("/account/assistant?review=application&job=6543219874&inline=1");
    const invalid = "/account/application-preview/greenhouse/6543219874?job=6543219870";
    expect(assistantWorkspaceHref(invalid, options)).toBe(invalid);
    const id = "5934d4a2-14d7-4056-a336-b470b60df581";
    expect(assistantWorkspaceHref(`/account/application-preview/lever/getmidas/${id}`, options))
      .toBe(`/account/assistant?review=application&board=getmidas&job=${id}&inline=1`);
    for (const suffix of [`unknown/${id}`, `getmidas/${id}?board=commencis`, `getmidas/${id}/apply`, "getmidas/123"]) {
      const path = `/account/application-preview/lever/${suffix}`;
      expect(assistantWorkspaceHref(path, options)).toBe(path);
    }
    expect(assistantWorkspaceHref("/account/application-preview", options))
      .toBe("/account/assistant?review=application#career-review");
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
    const invalid = "/account/application-preview/lever/uncatalogued/5934d4a2-14d7-4056-a336-b470b60df581";
    expect(assistantWorkspaceHref(invalid)).toBe(invalid);
  });
});
