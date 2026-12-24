import { z } from "zod";

import { applicationFields, isValidApplicationField, type ApplicationFieldKey } from "../greenhouse/answers";

export { applicationContactKey } from "./private-keys";

const optionalContact = (key: ApplicationFieldKey) => z.string().trim().max(applicationFields[key].maxLength)
  .refine((value) => !value || isValidApplicationField(key, value), "Enter a valid application profile value.");

// Keep projections separate from completed degree keys. Do not expose this as
// a general-purpose application field, or infer graduation as time passes.
// An explicitly approved in-progress year remains eligible throughout that year.
export function isEligibleExpectedBachelorYear(value: string, at = new Date()) {
  const year = at.getUTCFullYear();
  return /^\d{4}$/.test(value) && Number(value) >= year && Number(value) <= year + 10;
}

const storedContact = z.object({
  firstName: optionalContact("firstName"),
  lastName: optionalContact("lastName"),
  email: optionalContact("email"),
  phone: optionalContact("phone"),
  preferredName: optionalContact("preferredName").optional(),
  city: optionalContact("city").optional(),
  githubUrl: optionalContact("githubUrl").optional(),
  portfolioUrl: optionalContact("portfolioUrl").optional(),
  linkedinUrl: optionalContact("linkedinUrl").optional(),
  residenceCountry: optionalContact("residenceCountry").optional(),
  earliestStartDate: optionalContact("earliestStartDate").optional(),
  currentEmployer: optionalContact("currentEmployer").optional(),
  bachelorUniversity: optionalContact("bachelorUniversity").optional(),
  bachelorMajor: optionalContact("bachelorMajor").optional(),
  bachelorGraduationYear: optionalContact("bachelorGraduationYear").optional(),
  expectedBachelorGraduationYear: z.string().trim().max(4).optional(),
}).strict().refine((value) => !value.expectedBachelorGraduationYear ||
  !(value.bachelorUniversity || value.bachelorMajor || value.bachelorGraduationYear));

export const contactDraftSchema = storedContact.refine((value) =>
  !value.expectedBachelorGraduationYear || isEligibleExpectedBachelorYear(value.expectedBachelorGraduationYear));

// Validate against approval time so a projection expiring does not make
// unrelated contact details unusable. Review checks the current year again.
export const approvedContactSchema = z.object({
  v: z.literal(1),
  approvedAt: z.iso.datetime(),
  contact: storedContact.refine((value) => Object.values(value).some(Boolean)),
}).strict().refine(({ approvedAt, contact }) => !contact.expectedBachelorGraduationYear ||
  isEligibleExpectedBachelorYear(contact.expectedBachelorGraduationYear, new Date(approvedAt)));

export type ApprovedApplicationContact = z.infer<typeof approvedContactSchema>;

// Expand readers before enabling writes. Older builds use strict V1 parsing;
// a new sibling key would be exposed by their general profile endpoint and
// would survive withdrawal. Enable only after retiring all old DB readers.
export function expectedYearWritesEnabled() {
  return process.env.KARERA_EXPECTED_YEAR_WRITES === "1";
}

export function contactForStorage(approved: ApprovedApplicationContact): ApprovedApplicationContact {
  const { expectedBachelorGraduationYear: expected, ...legacy } = approved.contact;
  if (!expected?.trim()) return { ...approved, contact: legacy };
  if (!expectedYearWritesEnabled()) throw new Error("Expected year approval is not enabled");
  return approvedContactSchema.parse(approved);
}
