import { z } from "zod";

import { dimensions, valueLabel, valuesOf, vocabulary, type Dimension, type DimensionValue } from "../jobs/vocabulary";

/** Some job facts, for example a remote data role. The unit that questions are built from. */
export type FactSet = { [D in Dimension]?: DimensionValue<D> };

export const factSetSchema = z.object({
  work_mode: z.enum(valuesOf("work_mode")), task_family: z.enum(valuesOf("task_family")), seniority: z.enum(valuesOf("seniority")),
  location_market: z.enum(valuesOf("location_market")), company_type: z.enum(valuesOf("company_type")),
}).partial().strict().refine((facts) => Object.values(facts).some((value) => value !== undefined), "Name at least one fact");
const optionsSchema = z.array(factSetSchema).min(2).max(6);

/** The preference service reads at most this many answers. */
export const maxAnswers = 60;

export const answerSchema = z.union([z.number().int().min(0).max(5), z.enum(["none", "skip"])]);
export type Answer = z.infer<typeof answerSchema>;

const dimensionSchema = z.enum(dimensions as [Dimension, ...Dimension[]]);
/** One preference in words, as the person confirmed it. */
export const statementSchema = z.object({
  dimension: dimensionSchema,
  value: z.string().max(40).nullable(),
  stance: z.enum(["prefer", "avoid", "indifferent"]),
  strength: z.enum(["mild", "strong"]),
}).strict().refine(({ dimension, value, stance }) => stance === "indifferent" ? value === null
  : value !== null && Object.hasOwn(vocabulary[dimension].values, value), "Choose a value for this preference");
export type Statement = z.infer<typeof statementSchema>;

export const questionSchema = z.object({
  id: z.string().min(1).max(200),
  text: z.string().min(1).max(300),
  why: z.string().max(300).nullable(),
  options: optionsSchema,
  source: z.enum(["model", "built_in"]),
  gain: z.number(),
}).strict();
export type Question = z.infer<typeof questionSchema>;

/** What an answer means to the model. Stored with the answer, so it can be changed or taken back. */
export const evidenceSchema = z.discriminatedUnion("kind", [
  z.object({ v: z.literal(1), kind: z.literal("choice"), source: z.enum(["model", "built_in"]), options: optionsSchema, answer: answerSchema }).strict(),
  z.object({ v: z.literal(1), kind: z.literal("text"), statements: z.array(statementSchema).min(1).max(10), options: optionsSchema.nullable() }).strict(),
]);
export type Evidence = z.infer<typeof evidenceSchema>;

export function factsLabel(facts: FactSet): string {
  return dimensions.flatMap((dimension) => facts[dimension] ? [valueLabel(dimension, facts[dimension])] : []).join(" · ");
}

export function statementLabel({ dimension, value, stance, strength }: Statement): string {
  const name = vocabulary[dimension].label.toLowerCase();
  if (value === null) return `No strong view on ${name}`;
  const label = valueLabel(dimension, value);
  return stance === "prefer" ? `${strength === "strong" ? "Wants" : "Prefers"}: ${label}` : `${strength === "strong" ? "Avoids" : "Would rather not have"}: ${label}`;
}

export function answerLabel(options: readonly FactSet[], answer: Answer): string {
  if (answer === "none") return "No preference";
  if (answer === "skip") return "Skipped";
  return factsLabel(options[answer] ?? {});
}
