import { z } from "zod";

import { applicationFields, isValidApplicationField, type ApplicationFieldKey } from "../greenhouse/answers";

export { applicationContactKey } from "./private-keys";

const optionalContact = (key: ApplicationFieldKey) => z.string().trim().max(applicationFields[key].maxLength)
  .refine((value) => !value || isValidApplicationField(key, value), "Enter a valid application profile value.");

export const contactDraftSchema = z.object({
  firstName: optionalContact("firstName"),
  lastName: optionalContact("lastName"),
  email: optionalContact("email"),
  phone: optionalContact("phone"),
  portfolioUrl: optionalContact("portfolioUrl").optional(),
  linkedinUrl: optionalContact("linkedinUrl").optional(),
  residenceCountry: optionalContact("residenceCountry").optional(),
  earliestStartDate: optionalContact("earliestStartDate").optional(),
  currentEmployer: optionalContact("currentEmployer").optional(),
  bachelorUniversity: optionalContact("bachelorUniversity").optional(),
  bachelorMajor: optionalContact("bachelorMajor").optional(),
  bachelorGraduationYear: optionalContact("bachelorGraduationYear").optional(),
}).strict();

export const approvedContactSchema = z.object({
  v: z.literal(1),
  approvedAt: z.iso.datetime(),
  contact: contactDraftSchema.refine((value) => Object.values(value).some(Boolean)),
}).strict();

export type ApprovedApplicationContact = z.infer<typeof approvedContactSchema>;
