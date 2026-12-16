import { describe, expect, it } from "vitest";

import { blankSearchPreferences, hasSearchPreferencesRemovalConfirmation, parseSearchPreferencesForm } from "./preferences";

function testForm(input: Record<string, string | Blob>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(input)) data.set(key, value);
  return data;
}

describe("onboarding search preference input", () => {
  it("validates supported work modes, trims names and accepts an explicit blank save", () => {
    const input = { role: "  C++ / Ar-Ge uzmanı ", location: "  İstanbul, Türkiye ", workMode: "hybrid" };
    expect(parseSearchPreferencesForm(testForm(input))).toEqual({
      role: "C++ / Ar-Ge uzmanı", location: "İstanbul, Türkiye", workMode: "hybrid",
    });
    expect(parseSearchPreferencesForm(testForm(blankSearchPreferences))).toEqual(blankSearchPreferences);
  });

  it("permits React action metadata without including it as preference data", () => {
    expect(parseSearchPreferencesForm(testForm({
      ...blankSearchPreferences, "$ACTION_REF_1": "", "$ACTION_1:0": "fixture", "$ACTION_KEY": "fixture",
    }))).toEqual(blankSearchPreferences);
  });

  it("rejects unknown keys, missing controls, duplicate values, files and text outside the terms contract", () => {
    const duplicate = testForm(blankSearchPreferences);
    duplicate.append("role", "Engineer");
    for (const invalid of [
      duplicate,
      testForm({ ...blankSearchPreferences, userId: "peer" }),
      testForm({ ...blankSearchPreferences, cv: new File(["private"], "cv.txt") }),
      testForm({ ...blankSearchPreferences, role: new Blob(["private"]) }),
      testForm({ role: "Engineer", workMode: "remote" }),
      testForm({ ...blankSearchPreferences, workMode: "unknown" }),
      testForm({ ...blankSearchPreferences, role: "x".repeat(81) }),
      testForm({ ...blankSearchPreferences, role: "Engineer\n" }),
      testForm({ ...blankSearchPreferences, role: "Name <test@example.invalid>" }),
    ]) expect(parseSearchPreferencesForm(invalid)).toBeNull();
  });

  it("requires exact removal confirmation and no additional data fields", () => {
    const exact = testForm({ confirmation: "REMOVE_SEARCH_PREFERENCES", "$ACTION_ID_example": "" });
    expect(hasSearchPreferencesRemovalConfirmation(exact)).toBe(true);
    expect(hasSearchPreferencesRemovalConfirmation(testForm({}))).toBe(false);
    expect(hasSearchPreferencesRemovalConfirmation(testForm({ confirmation: "true" }))).toBe(false);
    exact.set("userId", "peer");
    expect(hasSearchPreferencesRemovalConfirmation(exact)).toBe(false);
  });
});
