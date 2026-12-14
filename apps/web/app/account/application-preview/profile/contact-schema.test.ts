import { describe, expect, it, vi } from "vitest";

import { blankDraft } from "../greenhouse/answers";
import { approvedContactSchema, contactDraftSchema, contactForStorage } from "./contact-schema";

describe("application contact approval", () => {
  it("accepts trimmed opted-in contact data and leaves unknown fields blank", () => {
    expect(approvedContactSchema.parse({
      v: 1, approvedAt: "2026-12-06T12:00:00.000Z",
      contact: { ...blankDraft, firstName: "  Ada  ", email: "sample@example.com" },
    }).contact).toEqual({ ...blankDraft, firstName: "Ada", email: "sample@example.com" });
  });

  it("rejects empty or unversioned approvals and extra facts that were not requested", () => {
    expect(approvedContactSchema.safeParse({ v: 1, approvedAt: "2026-12-06T12:00:00.000Z", contact: blankDraft }).success).toBe(false);
    expect(approvedContactSchema.safeParse({ contact: { ...blankDraft, firstName: "Ada" } }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, address: "sample address" }).success).toBe(false);
  });

  it("accepts reusable details without requiring contacts", () => {
    expect(approvedContactSchema.safeParse({
      v: 1, approvedAt: "2026-12-07T12:00:00.000Z",
      contact: { ...blankDraft, portfolioUrl: "https://portfolio.example.invalid/deniz",
        linkedinUrl: "https://www.linkedin.com/in/deniz-example", earliestStartDate: "2028-02-29", residenceCountry: "Türkiye" },
    }).success).toBe(true);
  });

  it("rejects unsafe links, incorrect profile destinations and impossible dates", () => {
    for (const details of [
      { portfolioUrl: "javascript:alert(1)" },
      { portfolioUrl: "https://user:password@example.invalid/path" },
      { portfolioUrl: "https://example.invalid/?secret=token" },
      { linkedinUrl: "https://linkedin.com.example.invalid/in/deniz" },
      { linkedinUrl: "https://www.linkedin.com/company/sample" },
      { earliestStartDate: "2027-02-29" },
      { residenceCountry: "Turkey\nGermany" },
      { earliestStartDate: "Apr 15, 2027" },
    ]) expect(contactDraftSchema.safeParse({ ...blankDraft, ...details }).success).toBe(false);
  });

  it("accepts opted-in completed education and employer without assuming missing facts", () => {
    const education = { currentEmployer: "  Example Lab  ", bachelorUniversity: "Fırat Üniversitesi",
      bachelorMajor: "Computer Engineering", bachelorGraduationYear: "2025" };
    expect(contactDraftSchema.parse({ ...blankDraft, ...education })).toMatchObject({ ...education, currentEmployer: "Example Lab" });
    for (const invalid of [{ bachelorGraduationYear: "2099" }, { bachelorGraduationYear: "2026–2027" },
      { bachelorUniversity: "Other" }, { bachelorMajor: "Not applicable" }, { currentEmployer: "None" },
      { currentEmployer: "Example\nLab" }]) {
      expect(contactDraftSchema.safeParse({ ...blankDraft, ...education, ...invalid }).success).toBe(false);
    }
  });

  it("approves a separate expected bachelor year without claiming completion", () => {
    const year = new Date().getUTCFullYear();
    const expected = { ...blankDraft, expectedBachelorGraduationYear: String(year + 1) };
    expect(contactDraftSchema.parse(expected)).toEqual(expected);
    expect(contactDraftSchema.parse({ ...expected, expectedBachelorGraduationYear: String(year) }))
      .toMatchObject({ expectedBachelorGraduationYear: String(year) });
    expect(approvedContactSchema.parse({ v: 1, approvedAt: new Date().toISOString(), contact: expected }).contact)
      .toEqual(expected);
    for (const bad of [String(year - 1), String(year + 11), "202A", "2027/28", "N/A"]) {
      expect(contactDraftSchema.safeParse({ ...expected, expectedBachelorGraduationYear: bad }).success).toBe(false);
    }
    for (const overlap of [{ bachelorUniversity: "Sample College" }, { bachelorMajor: "Engineering" },
      { bachelorGraduationYear: String(year - 1) }]) {
      const mixed = { ...expected, ...overlap };
      expect(contactDraftSchema.safeParse(mixed).success).toBe(false);
      expect(approvedContactSchema.safeParse({ v: 1, approvedAt: new Date().toISOString(), contact: mixed }).success).toBe(false);
    }
  });

  it("keeps legacy strict approvals until reader rollout, and does not serialize blank forecasts", () => {
    const legacy = { v: 1 as const, approvedAt: new Date().toISOString(), contact: { ...blankDraft, firstName: "Sample" } };
    const withYear = (year: string) => ({ ...legacy, contact: { ...legacy.contact, expectedBachelorGraduationYear: year } });
    const future = withYear(String(new Date().getUTCFullYear() + 1));
    try {
      vi.stubEnv("KARERA_EXPECTED_YEAR_WRITES", undefined);
      expect(contactForStorage(legacy)).toStrictEqual(legacy);
      for (const empty of ["", "  ", "\t"]) expect(contactForStorage(withYear(empty))).toStrictEqual(legacy);
      expect(() => contactForStorage(future)).toThrow(/not enabled/);
      expect(approvedContactSchema.parse(future)).toEqual(future); // reader is already expanded
      vi.stubEnv("KARERA_EXPECTED_YEAR_WRITES", "1");
      expect(contactForStorage(withYear("  "))).toStrictEqual(legacy);
      expect(contactForStorage(future)).toStrictEqual(future);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps other approved details readable after an expected year expires", () => {
    const expected = { ...blankDraft, email: "sample@example.invalid", expectedBachelorGraduationYear: "2020" };
    const previous = { v: 1, approvedAt: "2019-10-10T12:00:00.000Z", contact: expected };
    expect(approvedContactSchema.parse(previous).contact).toEqual(expected);
    expect(approvedContactSchema.safeParse({ ...previous, approvedAt: "2021-01-01T00:00:00.000Z" }).success).toBe(false);
  });

  it("rejects incorrect contact formats instead of publishing them to a draft", () => {
    expect(contactDraftSchema.safeParse({ ...blankDraft, email: "invalid" }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, phone: "+what" }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, firstName: "Line\nbreak" }).success).toBe(false);
  });
});
