import { z } from "zod";

import { contactFields, isValidContact, type ContactKey } from "../greenhouse/answers";

export const applicationContactKey = "kareraApplicationContactV1";

const optionalContact = (key: ContactKey) => z.string().trim().max(contactFields[key].maxLength)
  .refine((value) => !value || isValidContact(key, value), "Enter a valid contact value.");

export const contactDraftSchema = z.object({
  firstName: optionalContact("firstName"),
  lastName: optionalContact("lastName"),
  email: optionalContact("email"),
  phone: optionalContact("phone"),
}).strict();

export const approvedContactSchema = z.object({
  v: z.literal(1),
  approvedAt: z.iso.datetime(),
  contact: contactDraftSchema.refine((value) => Object.values(value).some(Boolean)),
}).strict();

export type ApprovedApplicationContact = z.infer<typeof approvedContactSchema>;
