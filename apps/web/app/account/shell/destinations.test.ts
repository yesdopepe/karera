import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { settingsSections } from "../settings/sections";
import { chatHome, destinations, isCurrent, openChatId, settingsHref } from "./destinations";

describe("account navigation", () => {
  it("marks the page and everything inside it, but not a sibling with a similar name", () => {
    expect(isCurrent("/account/jobs", "/account/jobs")).toBe(true);
    expect(isCurrent("/account/jobs/42", "/account/jobs")).toBe(true);
    expect(isCurrent("/account/jobs-archive", "/account/jobs")).toBe(false);
  });

  it("reads the open chat from the address", () => {
    expect(openChatId("/account/assistant")).toBeNull();
    expect(openChatId("/account/assistant/abc")).toBe("abc");
    expect(openChatId("/account/jobs/abc")).toBeNull();
  });

  it.each([chatHome, settingsHref, ...[...destinations, ...settingsSections].map(({ href }) => href)])("has a page behind %s", (href) => {
    expect(existsSync(new URL(`../..${href}/page.tsx`, import.meta.url))).toBe(true);
  });
});
