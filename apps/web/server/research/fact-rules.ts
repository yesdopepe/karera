import { z } from "zod";

import { hasContactDetails } from "../../app/account/cv/shareable-text";

/** Kinds of facts that can come from a CV, in the order people read them. */
export const cvFactKinds = ["experience", "project", "skill", "education"] as const;
export type CvFactKind = (typeof cvFactKinds)[number];
export const factLabels: Record<CvFactKind, string> = { experience: "Work experience", project: "Project", skill: "Skills", education: "Education" };

/** Room for two readings of a CV and some facts typed by hand. */
export const maxFacts = 40;
export const maxFactLength = 300;

const factText = (min: number) => z.string().trim().min(min).max(maxFactLength).refine((value) => !/[\r\n\p{Cc}\p{Cf}]/u.test(value), "Use one line.")
  .refine((value) => !hasContactDetails(value), "Leave out contact details.");

export const factInput = z.object({ text: factText(8) }).strict();

/** A fact from the checklist, with the words it had before the person changed it. */
export const cvFactInput = z.object({
  kind: z.enum(cvFactKinds), text: factText(2), quote: z.string().trim().max(1_000),
  /** The job title alone, when the CV says the job goes on. Answers "Current job title" in a form. */
  currentRole: z.string().trim().min(1).max(120).optional(),
  suggested: z.string().max(maxFactLength).optional(),
}).strict();
export type CvFactInput = z.infer<typeof cvFactInput>;
