import { z } from "zod";

import type { AnswerMap } from "./answers";
import type { FormSnapshot } from "./form";

/** What the application row keeps. Parsed on every read, because the row outlives any one version of this code. */
const answerValue = z.union([z.string().max(20_000), z.array(z.string().max(2_000)).max(300)]);
const field = z.object({
  key: z.string(), label: z.string(), help: z.string().optional(),
  kind: z.enum(["text", "textarea", "email", "phone", "url", "select", "multiselect", "radio", "checkboxes", "lookup", "file", "unknown"]),
  required: z.boolean(), section: z.enum(["main", "education", "demographic", "consent"]),
  options: z.array(z.string()).optional(), maxLength: z.number().optional(),
});
const snapshotSchema: z.ZodType<FormSnapshot> = z.object({
  adapter: z.string(), company: z.string(), title: z.string(), location: z.string().nullable(), url: z.string(),
  fields: z.array(field), openHash: z.string(), filledHash: z.string(), captcha: z.boolean(),
});
const source = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("profile"), label: z.string() }),
  z.object({ kind: z.literal("saved") }),
  z.object({ kind: z.literal("draft"), quotes: z.array(z.object({ label: z.string(), quote: z.string() })) }),
  z.object({ kind: z.literal("form") }),
  z.object({ kind: z.literal("person") }),
]);
const preparedSchema = z.object({
  answers: z.record(z.string(), z.object({ value: answerValue, source })),
  notTaken: z.array(z.string()),
  resume: z.object({ revision: z.uuid(), filename: z.string() }).nullable(),
  resumeAttached: z.boolean(),
  draftWithAi: z.boolean(),
  draftsUnavailable: z.boolean(),
});
export type Prepared = Omit<z.infer<typeof preparedSchema>, "answers"> & { answers: AnswerMap };

export const emptyPrepared = (draftWithAi: boolean): Prepared =>
  ({ answers: {}, notTaken: [], resume: null, resumeAttached: false, draftWithAi, draftsUnavailable: false });

export function readSnapshot(value: unknown): FormSnapshot | null {
  const parsed = snapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
export function readPrepared(value: unknown): Prepared {
  const parsed = preparedSchema.safeParse(value);
  return parsed.success ? parsed.data : emptyPrepared(false);
}

/** Why an application needs the person, or why a step stopped before anything was sent. */
export const reasons = [
  "captcha", "login", "unknown_form", "unknown_field", "missing_answers", "form_changed", "refused", "not_received",
  "posting_closed", "unreachable", "browser_unavailable", "unexpected", "interrupted",
  "submit_off", "approval_expired", "approval_stale", "already_applied", "submitted_by_person",
] as const;
export type Reason = (typeof reasons)[number];
export const readReason = (value: string | null): Reason | null => reasons.find((reason) => reason === value) ?? null;
