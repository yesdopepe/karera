import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { settingsSections } from "../settings/sections";
import { currentState, destinations } from "./destinations";

describe("account navigation", () => {
  it("marks the exact page and the area around a nested page", () => {
    expect(currentState("/account/jobs", "/account/jobs")).toBe("page");
    expect(currentState("/account/jobs/42", "/account/jobs")).toBe("true");
    expect(currentState("/account/jobs-archive", "/account/jobs")).toBeUndefined();
  });

  it.each([...destinations, ...settingsSections].map(({ href }) => href))("has a page behind %s", (href) => {
    expect(existsSync(new URL(`../..${href}/page.tsx`, import.meta.url))).toBe(true);
  });
});
