import { z } from "zod";

// The role, skills line and project that Karera kept before every fact became its own record
// (migration 0006 moved them). Only the frozen evaluation in evaluation/q3 still uses this shape.
const limits = { role: 80, skills: 160, project: 220 } as const;

const factString = (max: number) => z.string().trim().max(max).refine((value) => !/[\r\n\p{Cc}\p{Cf}]/u.test(value)
  && !/@|https?:\/\/|www\./i.test(value) && !/\d[\d ().+-]{6,}\d/.test(value));

export const approvedCvFactsSchema = z.object({
  v: z.literal(1),
  approvedAt: z.iso.datetime(),
  facts: z.object({ role: factString(limits.role), skills: factString(limits.skills), project: factString(limits.project) }).strict()
    .refine((facts) => Object.values(facts).some(Boolean)),
}).strict();

export type ApprovedCvFacts = z.infer<typeof approvedCvFactsSchema>;
