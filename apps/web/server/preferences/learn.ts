import type { Database } from "../db/client";
import { createLlm, LlmError, type Llm } from "../llm/client";
import { claimUsage } from "../llm/usage";
import { logger } from "../observability/logger";
import { answerLabel, factsLabel, statementLabel, type Answer, type Statement } from "./evidence";
import { interpretText, proposeQuestions, type Interpretation, type ProposedQuestion } from "./propose";
import { preferenceService, PreferenceServiceError, type PlayRound, type Round } from "./service";
import {
  answerable, changePreferences, deleteAnswer, insertAnswer, loadPreferences, maxAnswers, openJobFacts, PreferenceError, saveLearned, updateAnswer,
  type ModelNotice, type PreferenceState,
} from "./store";

export type Tools = { play?: PlayRound; llm?: Llm };
const day = 86_400;

const questionLlm = (db: Database, userId: string) => createLlm({
  timeoutMs: 40_000, claim: () => claimUsage(db, userId, { purpose: "preference-question", limit: 80, windowSeconds: day }),
});
const textLlm = (db: Database, userId: string) => createLlm({
  timeoutMs: 40_000, claim: () => claimUsage(db, userId, { purpose: "preference-text", limit: 40, windowSeconds: day }),
});

export type PreferenceView = {
  question: null | { id: string; text: string; why: string | null; source: "model" | "built_in"; options: string[] };
  notice: ModelNotice | null;
  stopSuggested: boolean;
  /** False when the answers are saved but the list does not use the latest one yet. */
  upToDate: boolean;
  serviceDown: boolean;
  answers: {
    id: string; question: string; answer: string; kind: "choice" | "text";
    options: string[]; chosen: Answer | null; statements: Statement[]; labels: string[];
  }[];
};

export function viewPreferences(state: PreferenceState, serviceDown = false): PreferenceView {
  const { learned } = state;
  return {
    question: learned.question && {
      id: learned.question.id, text: learned.question.text, why: learned.question.why, source: learned.question.source,
      options: learned.question.options.map(factsLabel),
    },
    notice: learned.question ? learned.notice : null,
    stopSuggested: learned.stop && learned.computed === learned.revision,
    upToDate: learned.computed === learned.revision,
    serviceDown,
    answers: state.answers.map(({ id, question, answer, evidence }) => ({
      id, question, answer, kind: evidence.kind,
      options: evidence.kind === "choice" ? evidence.options.map(factsLabel) : [],
      chosen: evidence.kind === "choice" ? evidence.answer : null,
      statements: evidence.kind === "text" ? evidence.statements : [],
      labels: evidence.kind === "text" ? evidence.statements.map(statementLabel) : [],
    })),
  };
}

const learnedFrom = (round: Round) => ({
  sd: Object.fromEntries(Object.entries(round.weights).map(([key, { sd }]) => [key, sd])),
  importance: round.importance, stop: round.stop_suggested, threshold: round.stop_threshold_bits,
});
const meansFrom = (round: Round) => Object.fromEntries(Object.entries(round.weights).map(([key, { mean }]) => [key, mean]));

/** Recomputes the weights from every answer. The answers stay saved when the service is away. */
async function relearn(db: Database, userId: string, tools: Tools): Promise<PreferenceView> {
  const play = tools.play ?? preferenceService();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const state = await loadPreferences(db, userId);
    if (state.learned.computed === state.learned.revision) return viewPreferences(state);
    let round: Round;
    try {
      const facts = await openJobFacts(db);
      round = await play({ answers: state.answers.map((item) => item.evidence), available: facts ? valueNames(facts) : undefined });
    } catch (error) {
      if (!(error instanceof PreferenceServiceError)) throw error;
      logger.warn("preference_service_failed", { code: error.code });
      return viewPreferences(state, true);
    }
    // Someone may have answered in another tab meanwhile. Then learn again from all answers.
    await saveLearned(db, state.profileId, state.learned.revision, {
      modelVersion: round.model_version, round: state.answers.length, weights: meansFrom(round), gain: round.max_gain_bits, learned: learnedFrom(round),
    });
  }
  return viewPreferences(await loadPreferences(db, userId));
}

const valueNames = (facts: Record<string, Record<string, number>>) => Object.fromEntries(Object.entries(facts).map(([dimension, values]) => [dimension, Object.keys(values)]));

export function getPreferences(db: Database, userId: string, tools: Tools = {}): Promise<PreferenceView> {
  return relearn(db, userId, tools);
}

/** Picks and saves the next question. Asking twice returns the same one. `more` goes on after a suggested stop. */
export async function nextQuestion(db: Database, userId: string, options: Tools & { more?: boolean } = {}): Promise<PreferenceView> {
  const state = await loadPreferences(db, userId);
  if (state.learned.question || state.answers.length >= maxAnswers) return relearn(db, userId, options);
  const current = state.learned.computed === state.learned.revision;
  if (current && state.learned.stop && !options.more) return viewPreferences(state);

  const answers = state.answers.map((item) => item.evidence);
  const facts = await openJobFacts(db);
  const available = facts ? valueNames(facts) : undefined;
  const play = options.play ?? preferenceService();
  let proposed: ProposedQuestion[] = [];
  let notice: ModelNotice | null = null;
  let round: Round;
  try {
    const before = await play({ answers, available });
    if (!before.stop_suggested || options.more) {
      try {
        proposed = await proposeQuestions(options.llm ?? questionLlm(db, userId), { answers, weights: before.weights, openJobs: facts });
        if (!proposed.length) notice = "invalid_output";
      } catch (error) {
        if (!(error instanceof LlmError)) throw error;
        notice = error.code;
        logger.warn("preference_questions_failed", { code: error.code });
      }
    }
    round = proposed.length ? await play({ answers, available, candidates: proposed }) : before;
  } catch (error) {
    if (!(error instanceof PreferenceServiceError)) throw error;
    logger.warn("preference_service_failed", { code: error.code });
    return viewPreferences(state, true);
  }

  const picked = round.question;
  const words = picked?.source === "candidate" ? proposed.find((item) => item.id === picked.id) : undefined;
  const show = picked && (!round.stop_suggested || options.more);
  await saveLearned(db, state.profileId, state.learned.revision, {
    modelVersion: round.model_version, round: answers.length, weights: meansFrom(round), gain: round.max_gain_bits,
    learned: {
      ...learnedFrom(round), notice,
      question: show ? {
        // The revision makes an answer to an older copy of the page detectable.
        id: `${state.learned.revision}:${picked.id}`.slice(0, 200), text: words?.text ?? picked.text ?? "Which would you prefer?", why: words?.why ?? null,
        options: picked.options.map((option) => option.features), source: words ? "model" : "built_in", gain: picked.gain_bits,
      } : null,
    },
  });
  return viewPreferences(await loadPreferences(db, userId));
}

export async function answerQuestion(db: Database, userId: string, input: { questionId: string; answer: Answer }, tools: Tools = {}): Promise<PreferenceView> {
  await changePreferences(db, userId, async (tx, state) => {
    const question = answerable(state.learned.question, input.questionId);
    if (state.answers.length >= maxAnswers) throw new PreferenceError("too_many");
    if (typeof input.answer === "number" && input.answer >= question.options.length) throw new PreferenceError("outdated");
    await insertAnswer(tx, state.profileId, {
      question: question.text, answer: answerLabel(question.options, input.answer), gain: question.gain,
      evidence: { v: 1, kind: "choice", source: question.source, options: question.options, answer: input.answer },
    });
    return { learned: { question: null, revision: state.learned.revision + 1 }, result: null };
  });
  return relearn(db, userId, tools);
}

/** Reads the person's words with the model. Nothing is saved until they confirm the result. */
export async function readText(db: Database, userId: string, input: { text: string; questionId: string | null }, tools: Tools = {}): Promise<Interpretation> {
  const { learned } = await loadPreferences(db, userId);
  const question = learned.question?.id === input.questionId ? learned.question : null;
  return interpretText(tools.llm ?? textLlm(db, userId), input.text, question);
}

export async function saveText(db: Database, userId: string, input: { text: string; statements: Statement[]; questionId: string | null }, tools: Tools = {}): Promise<PreferenceView> {
  await changePreferences(db, userId, async (tx, state) => {
    const question = input.questionId === null ? null : answerable(state.learned.question, input.questionId);
    if (state.answers.length >= maxAnswers) throw new PreferenceError("too_many");
    await insertAnswer(tx, state.profileId, {
      question: question?.text ?? "In your own words", answer: input.text, gain: question?.gain ?? null,
      evidence: { v: 1, kind: "text", statements: input.statements, options: question?.options ?? null },
    });
    return { learned: { revision: state.learned.revision + 1, ...(question ? { question: null } : {}) }, result: null };
  });
  return relearn(db, userId, tools);
}

/** Changes what an earlier answer means. */
export async function changeAnswer(db: Database, userId: string, input: { id: string; answer: Answer } | { id: string; statements: Statement[] }, tools: Tools = {}): Promise<PreferenceView> {
  await changePreferences(db, userId, async (tx, state) => {
    const stored = state.answers.find((item) => item.id === input.id);
    if (!stored) throw new PreferenceError("not_found");
    const { evidence } = stored;
    if (evidence.kind === "choice" && "answer" in input) {
      if (typeof input.answer === "number" && input.answer >= evidence.options.length) throw new PreferenceError("outdated");
      await updateAnswer(tx, state.profileId, input.id, { answer: answerLabel(evidence.options, input.answer), evidence: { ...evidence, answer: input.answer } });
    } else if (evidence.kind === "text" && "statements" in input) {
      await updateAnswer(tx, state.profileId, input.id, { answer: stored.answer, evidence: { ...evidence, statements: input.statements } });
    } else throw new PreferenceError("outdated");
    return { learned: { revision: state.learned.revision + 1 }, result: null };
  });
  return relearn(db, userId, tools);
}

/** Takes one answer back. Its question may then be asked again. */
export async function removeAnswer(db: Database, userId: string, id: string, tools: Tools = {}): Promise<PreferenceView> {
  await changePreferences(db, userId, async (tx, state) => {
    if (!await deleteAnswer(tx, state.profileId, id)) throw new PreferenceError("not_found");
    return { learned: { revision: state.learned.revision + 1 }, result: null };
  });
  return relearn(db, userId, tools);
}
