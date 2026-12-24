import { z } from "zod";

import { getApprovedApplicationContact } from "../../../app/account/application-preview/profile/persistence";
import { getSavedResumeMetadata } from "../../../app/account/application-preview/profile/resume/persistence";
import { getSearchPreferences } from "../../../app/account/onboarding/persistence";
import { logger } from "../../observability/logger";
import type { PreferenceView } from "../../preferences/learn";
import { durationsIn } from "../../research/durations";
import { listFacts } from "../../research/facts";
import type { Card } from "../contract";
import { count, defineTool, short, ToolProblem, type ToolResult } from "./tool";

const words = (key: string) => key.replace(/([A-Z])/g, " $1").toLowerCase();

export const readProfile = defineTool({
  name: "read_profile",
  description: "Read what the person approved about themselves: work facts from their CV, the search they set up, what they answered about preferences, whether a CV file is saved, and which contact details are filled in. "
    + "This is the only source for statements about the person.",
  input: z.object({}).strict(),
  repeatable: true,
  running: () => "Reading your approved profile",
  async run({ db, userId, caller }) {
    const facts = await listFacts(db, userId);
    const contact = await getApprovedApplicationContact(userId);
    const resume = await getSavedResumeMetadata(userId);
    const search = await getSearchPreferences(userId);
    const preferences = await caller.preferences.get();
    // The values stay on the server: the model only needs to know what is there.
    const filled = Object.entries(contact?.contact ?? {}).flatMap(([key, value]) => value ? [words(key)] : []);
    return {
      label: facts.length ? `Read ${count(facts.length, "approved fact")} from your profile` : "Your profile has no approved work facts yet",
      output: {
        work_facts: facts.map(({ label, text }) => {
          const lengths = durationsIn(text).map(({ period, length }) => `${period}: ${length}`);
          return { label, text, ...(lengths.length ? { how_long: lengths } : {}) };
        }),
        cv_file_saved: Boolean(resume), contact_details_filled: filled, search_set_up: search,
        preferences: preferences.answers.slice(-20).map(({ question, answer, labels }) => labels.length ? labels.join(", ") : `${question} → ${answer}`),
        ...(facts.length ? {} : { next_step: "The person can add a CV with the + button in the message box, or in Settings, CV and details. There Karera can suggest facts from it." }),
      },
      shown: { detail: facts.map(({ label, text }) => `${label}: ${text}`) },
    };
  },
});

function questionResult(view: PreferenceView, before = ""): ToolResult {
  const notes = [
    ...(view.serviceDown ? ["The learning service did not answer. Answers are saved and will change the job ranking later."] : []),
    ...(view.stopSuggested ? ["Karera has learned enough to rank jobs well. More questions are optional."] : []),
  ];
  const { question } = view;
  if (!question && view.serviceDown) {
    // A saved answer is still a success. Only asking failed.
    return { label: before || "Questions are not available right now", failed: !before, output: { question: null, answered: view.answers.length, notes: ["No question can be shown now. The person can still say in their own words what they prefer."] } };
  }
  if (!question) return { label: before || "No more questions right now", output: { question: null, answered: view.answers.length, notes } };
  const card: Card = {
    type: "question", questionId: question.id, text: question.text, why: question.why ?? "", chosen: null,
    choices: [...question.options.map((label, index) => ({ id: String(index), label, answer: index })),
      { id: "none", label: "None of these", answer: "none" as const }, { id: "skip", label: "Skip", answer: "skip" as const }],
  };
  return {
    label: before || "Chose a question about what you prefer",
    output: { question_id: question.id, question: question.text, options: question.options, answered: view.answers.length, notes, on_screen: "The question is shown with its answers as buttons. Do not repeat it or the options. One short sentence is enough." },
    shown: { card },
  };
}

export const askPreference = defineTool({
  name: "ask_preference",
  description: "Show the person the most useful question about what kind of job they prefer. The answer improves the job ranking. Use it when they want better matches or ask to be asked.",
  input: z.object({ more: z.boolean().optional().describe("true when the person wants to go on although Karera already knows enough.") }).strict(),
  repeatable: true,
  running: () => "Choosing a question",
  run: async ({ caller }, { more = false }) => questionResult(await caller.preferences.next({ more })),
});

export const answerPreference = defineTool({
  name: "answer_preference",
  description: "Store the person's answer to the question that is on screen, when their message clearly picks one of its options. The next question is then shown.",
  input: z.object({ question_id: z.string().min(1).max(200), choice: z.union([z.number().int().min(0).max(5).describe("Index of the option, from 0."), z.enum(["none", "skip"])]) }).strict(),
  guarded: true, repeatable: false,
  running: () => "Saving your answer and choosing the next question",
  async run({ caller }, { question_id, choice }) {
    const view = await caller.preferences.answer({ questionId: question_id, answer: choice });
    const saved = view.answers.at(-1);
    // The answer is stored. When the next question cannot be chosen, that is still a success.
    const next = await caller.preferences.next({ more: false }).catch((error: unknown) => { logger.warn("chat_next_question_failed", { error }); return view; });
    return questionResult(next, saved ? `Saved your answer: ${short(saved.answer, 120)}` : "Saved your answer");
  },
});

export const savePreference = defineTool({
  name: "save_preference",
  description: "Store preferences that the person states in their own words in their latest message, such as \"only remote, no sales\". Karera reads that message itself, so this takes no text.",
  input: z.object({ question_id: z.string().min(1).max(200).optional().describe("Only when the message answers the question on screen.") }).strict(),
  guarded: true, repeatable: false,
  running: () => "Saving what you prefer",
  async run({ caller, said }, { question_id }) {
    const text = (said.at(-1) ?? "").slice(0, 1_000);
    const questionId = question_id ?? null;
    const read = await caller.preferences.readText({ text, questionId });
    if (read.status !== "ok") throw new ToolProblem("The preferences in this message could not be read just now. Nothing was saved. They can be added on the Jobs page.");
    if (!read.statements.length) {
      return { label: "Found no job preference to save", failed: true, output: { saved: [], not_covered: read.notCovered, note: "Nothing was saved. Karera can learn work mode, type of work, level, job market and type of organisation." } };
    }
    const view = await caller.preferences.saveText({ text, questionId, statements: read.statements.map(({ quote: _quote, ...statement }) => statement) });
    const labels = view.answers.at(-1)?.labels ?? [];
    return {
      label: `Saved ${labels.length ? short(labels.join(", "), 160) : count(read.statements.length, "preference")}`,
      output: { saved: labels, ...(read.notCovered ? { not_saved: `${read.notCovered} Karera has no preference for this. Say plainly that this part was not saved.` } : {}), note: "Jobs like this now rank higher. Other jobs stay in the list, further down. It can be changed on the Jobs page." },
    };
  },
});
