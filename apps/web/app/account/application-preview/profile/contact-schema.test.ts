import { describe, expect, it } from "vitest";

import { blankDraft } from "../greenhouse/answers";
import { approvedContactSchema, contactDraftSchema } from "./contact-schema";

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

  it("rejects incorrect contact formats instead of publishing them to a draft", () => {
    expect(contactDraftSchema.safeParse({ ...blankDraft, email: "invalid" }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, phone: "+what" }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, firstName: "Line\nbreak" }).success).toBe(false);
  });
});
