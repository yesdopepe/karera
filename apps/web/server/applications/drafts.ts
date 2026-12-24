import { z } from "zod";

import type { Llm } from "../llm/client";
import { answered, type AnswerMap, type ApprovedFacts } from "./answers";
import { checkAnswer, type AnswerValue, type FormField } from "./form";
import { questionTopic } from "./questions";

type FactItem = { id: string; label: string; text: string };

/** Only approved work and education facts leave the app. No contact details. */
export function draftFacts({ contact, work }: ApprovedFacts): FactItem[] {
  const facts: [string, string, string | undefined][] = [
    ["role", "Role or title", work?.role], ["skills", "Skills", work?.skills], ["project", "Project contribution", work?.project],
    ["employer", "Current employer", contact?.currentEmployer],
    ["university", "University (bachelor's, completed)", contact?.bachelorUniversity],
    ["major", "Major", contact?.bachelorMajor], ["graduation", "Graduation year", contact?.bachelorGraduationYear],
  ];
  return facts.flatMap(([id, label, text]) => text?.trim() ? [{ id, label, text: text.trim() }] : []);
}

const maxQuestions = 10;
const draftable = new Set<FormField["kind"]>(["text", "textarea", "select", "radio", "multiselect", "checkboxes"]);

/** Open questions the model may help with. Personal, legal and pay questions never reach it. */
export function draftQuestions(fields: readonly FormField[], answers: AnswerMap): FormField[] {
  return fields.filter((field) => draftable.has(field.kind) && field.section === "main"
    && questionTopic(field) === "general" && !answered(field, answers) && !Object.hasOwn(answers, field.key)
    && field.label.length <= 600 && (field.options?.length ?? 0) <= 40)
    // Required questions first, because they block the application.
    .sort((a, b) => Number(b.required) - Number(a.required)).slice(0, maxQuestions);
}

const outputSchema = z.object({
  answers: z.array(z.object({
    question: z.string().max(12),
    values: z.array(z.string().max(2_000)).max(12),
    sources: z.array(z.object({ fact: z.string().max(20), quote: z.string().max(300) }).strict()).max(4),
  }).strict()).max(maxQuestions),
}).strict();

const instructions = "You help a person fill in a job application. You get questions, the job, and facts the person approved. "
  + "For each question you can answer from the facts, return its id, the answer in values, and in sources every fact you used with an exact quote copied from that fact. "
  + "Use only the facts for anything about the person. Never state an experience, number, date, language level, motivation or preference that the facts do not contain. "
  + "If a question has options, values must be copied exactly from the options, and only when a fact directly supports the choice. "
  + "If a question has no options, values has one plain first-person answer in the question's language, at most 90 words. "
  + "Leave a question out if the facts do not answer it. An empty list is a good result. Do not address the company as if you know the person's feelings about it.";

const plain = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const numbers = (text: string): string[] => text.match(/\d+/g) ?? [];

/**
 * Drafts are suggestions for review, each tied to the approved facts it uses.
 * Anything that cannot be traced to a sent fact is dropped.
 */
export async function draftAnswers(input: {
  fields: readonly FormField[]; answers: AnswerMap; facts: ApprovedFacts;
  job: { title: string; company: string }; llm: Llm;
}): Promise<AnswerMap> {
  const facts = draftFacts(input.facts);
  const questions = draftQuestions(input.fields, input.answers);
  if (!facts.length || !questions.length) return {};
  const output = await input.llm.json({
    instructions, schema: outputSchema, schemaName: "application_drafts", maxTokens: 2_500,
    data: {
      job: input.job, facts,
      questions: questions.map((field, index) => ({
        id: "q" + index, question: field.label, ...(field.help ? { note: field.help.slice(0, 400) } : {}),
        ...(field.options ? { options: field.options, chooseMany: field.kind === "multiselect" || field.kind === "checkboxes" } : {}),
      })),
    },
  });
  const drafts: AnswerMap = {};
  for (const item of output.answers) {
    const index = /^q\d+$/.test(item.question) ? Number(item.question.slice(1)) : -1;
    const field = questions[index];
    if (!field || Object.hasOwn(drafts, field.key) || !item.values.length || !item.sources.length) continue;
    const quotes = item.sources.flatMap(({ fact, quote }) => {
      const source = facts.find(({ id }) => id === fact);
      return source && plain(quote) && plain(source.text).includes(plain(quote)) ? [{ label: source.label, quote: quote.trim() }] : [];
    });
    if (quotes.length !== item.sources.length) continue;
    const many = field.kind === "multiselect" || field.kind === "checkboxes";
    if (!many && item.values.length !== 1) continue;
    const value: AnswerValue = many ? item.values : item.values[0]!.trim();
    if (value === "" || checkAnswer(field, value)) continue;
    if (!field.options) {
      // An invented number is the easiest false claim to miss while reviewing.
      const known = new Set([...facts.flatMap(({ text }) => numbers(text)), ...numbers(input.job.title)]);
      if (numbers(value as string).some((number) => !known.has(number))) continue;
      if (/https?:|www\.|@/i.test(value as string)) continue;
    }
    drafts[field.key] = { value, source: { kind: "draft", quotes } };
  }
  return drafts;
}
