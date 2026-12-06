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

  it("rejects incorrect contact formats instead of publishing them to a draft", () => {
    expect(contactDraftSchema.safeParse({ ...blankDraft, email: "invalid" }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, phone: "+what" }).success).toBe(false);
    expect(contactDraftSchema.safeParse({ ...blankDraft, firstName: "Line\nbreak" }).success).toBe(false);
  });
});
