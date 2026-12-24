import { z } from "zod";

import { dimensions, isValueOf, valuesOf, vocabulary, type Dimension } from "../jobs/vocabulary";
import type { Llm } from "../llm/client";
import { quoteFound } from "../jobs/extract";
import { answerLabel, factSetSchema, factsLabel, statementSchema, type Evidence, type FactSet, type Statement } from "./evidence";

const nullableFacts = z.object({
  work_mode: z.enum(valuesOf("work_mode")).nullable(), task_family: z.enum(valuesOf("task_family")).nullable(),
  seniority: z.enum(valuesOf("seniority")).nullable(), location_market: z.enum(valuesOf("location_market")).nullable(),
  company_type: z.enum(valuesOf("company_type")).nullable(),
}).strict();

export const proposalSchema = z.object({
  questions: z.array(z.object({
    options: z.array(nullableFacts).min(2).max(5),
    text: z.string().min(8).max(200),
    why: z.string().min(8).max(200),
  }).strict()).min(6).max(8),
}).strict();

const proposalInstructions = `You help a job search tool learn what one person wants. Propose 6 to 8 short questions. The tool then calculates which one teaches it the most and asks only that one.

Every question offers 2 to 5 options. An option is a set of job facts: set one or two of the five fields and leave the others null. All options in one question set the same fields and must differ. Use only values listed under "openJobs"; a higher count means more jobs would move in the list.

Make the questions different from each other:
- some about one field, comparing the values that are still uncertain for this person
- some trade-offs between two fields, for example the preferred work mode with a less wanted level against the reverse. A trade-off shows which field matters more, so use values the person seems to like and dislike
- never repeat a question from "earlier", also not with the options in another order

"weights" is what the tool believes now: mean above 0 is liked, below 0 is disliked, and a large sd is uncertain. Prefer uncertain fields that matter.

text: the question as one short plain English sentence that fits all options without naming them, for example "Which of these jobs would you take?" or "Where would you like to work?".
why: one short plain sentence that tells the person how the answer changes their list, for example "This shows whether location matters more to you than level.". Do not mention weights, models or statistics.`;

export type ProposedQuestion = { id: string; text: string; why: string; options: FactSet[] };
export type OpenJobs = Record<Dimension, Record<string, number>>;

const clean = (facts: z.infer<typeof nullableFacts>) => Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== null));
const unsafe = /https?:|www\.|[<>{}[\]]/i;

/** Keeps only questions that the preference model can learn from and that concern open jobs. */
export function checkProposals(output: z.output<typeof proposalSchema>, openJobs: OpenJobs | null): ProposedQuestion[] {
  const seen = new Set<string>();
  return output.questions.flatMap(({ options, text, why }, index) => {
    if (unsafe.test(text) || unsafe.test(why)) return [];
    const facts = options.map((option) => factSetSchema.safeParse(clean(option)));
    if (!facts.every((option) => option.success)) return [];
    const sets = facts.map((option) => option.data!);
    const fields = sets.map((set) => Object.keys(set).sort().join());
    // Options with different fields would compare a known fact with an unknown one.
    if (new Set(fields).size !== 1 || fields[0]!.split(",").length > 2) return [];
    const signature = sets.map((set) => JSON.stringify(Object.entries(set).sort())).sort();
    if (new Set(signature).size !== sets.length || seen.has(signature.join())) return [];
    if (openJobs && sets.some((set) => dimensions.some((dimension) => set[dimension] && !openJobs[dimension][set[dimension]]))) return [];
    seen.add(signature.join());
    return [{ id: "ai-" + index, text: text.trim(), why: why.trim(), options: sets }];
  });
}

export async function proposeQuestions(llm: Llm, context: {
  answers: readonly Evidence[]; weights: Record<string, { mean: number; sd: number }>; openJobs: OpenJobs | null;
}): Promise<ProposedQuestion[]> {
  const output = await llm.json({
    schema: proposalSchema, schemaName: "karera_preference_questions", maxTokens: 4_000, temperature: 0.4,
    instructions: proposalInstructions,
    // Structured answers only. The person's own words, CV and name are never sent here.
    data: {
      openJobs: context.openJobs ?? Object.fromEntries(dimensions.map((dimension) => [dimension, valuesOf(dimension)])),
      earlier: context.answers.map((item) => item.kind === "choice"
        ? { options: item.options.map(factsLabel), answer: answerLabel(item.options, item.answer) }
        : { statements: item.statements, replacedQuestion: item.options?.map(factsLabel) ?? null }),
      weights: Object.fromEntries(Object.entries(context.weights).map(([key, { mean, sd }]) => [key, { mean: round(mean), sd: round(sd) }])),
    },
  });
  return checkProposals(output, context.openJobs);
}
const round = (value: number) => Math.round(value * 100) / 100;

export const interpretationSchema = z.object({
  // Written first on purpose. Without it the model often returned an empty list.
  wishes: z.array(z.string().min(1).max(300)).max(10),
  statements: z.array(z.object({
    quote: z.string().min(1).max(300),
    dimension: z.enum(dimensions as [Dimension, ...Dimension[]]),
    value: z.string().max(40).nullable(),
    stance: z.enum(["prefer", "avoid", "indifferent"]),
    strength: z.enum(["mild", "strong"]),
  }).strict()).max(10),
  not_covered: z.string().max(300).nullable(),
}).strict();

const interpretationInstructions = `A person describes in their own words, in any language, what they want from a job. Turn it into structured preferences.
wishes: first copy each part of the text that says what they want, do not want or do not mind.
statements: then go through the wishes. For each preference give:
- quote: the exact words that show it, copied from the text
- dimension and value: only from "vocabulary". value is null only when stance is indifferent
- stance: prefer, avoid, or indifferent when they say a dimension does not matter
- strength: strong for must, never, only, hate, love. mild for maybe, ideally, would be nice, or a plain wish without emphasis
Report only what the text says. Do not guess related preferences. If a word covers several values, such as "a data job", give one preference for each value with the same quote. If the person answers the "question" shown to them, use it to understand words such as "the first one".
not_covered: one short plain English sentence about wishes that no dimension covers, such as salary, or null.
If the text states no preference, return an empty list.`;

export type Interpretation = { statements: (Statement & { quote: string })[]; notCovered: string | null };

/** No dimension holds pay. The model tends to file it as "work mode does not matter", which would undo a real preference. */
const aboutPay = /(?<!\p{L})(?:salary|pay|paid|wage|income|maaş\p{L}*|ücret\p{L}*)(?!\p{L})|[€$£₺]|\d\s*(?:k|bin|euros?|eur|usd|gbp|dollars?|pounds?|try|tl|lira)(?!\p{L})/iu;

/** Reads free text into preferences. Every one keeps the words it came from, and the person checks them. */
export async function interpretText(llm: Llm, text: string, question: { text: string; options: readonly FactSet[] } | null): Promise<Interpretation> {
  const output = await llm.json({
    schema: interpretationSchema, schemaName: "karera_preference_text", maxTokens: 2_000, instructions: interpretationInstructions,
    data: {
      text, vocabulary: Object.fromEntries(dimensions.map((dimension) => [dimension, vocabulary[dimension].values])),
      question: question && { text: question.text, options: question.options.map(factsLabel) },
    },
  });
  const seen = new Set<string>();
  const statements = output.statements.flatMap(({ quote, ...raw }) => {
    const value = raw.stance === "indifferent" ? null : raw.value;
    if (value !== null && !isValueOf(raw.dimension, value)) return [];
    const parsed = statementSchema.safeParse({ ...raw, value });
    const key = raw.dimension + ":" + value;
    if (value === null && aboutPay.test(quote)) return [];
    if (!parsed.success || seen.has(key) || !quoteFound(quote, text)) return [];
    seen.add(key);
    return [{ ...parsed.data, quote }];
  });
  return { statements, notCovered: output.not_covered && !unsafe.test(output.not_covered) ? output.not_covered : null };
}
