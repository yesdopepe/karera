import { z } from "zod";

import type { DraftSentence, RemovedSentence } from "../db/schema";
import type { Llm } from "../llm/client";
import { sameRegion } from "./place-names";
import { cutText, foldWords, looksLikeInstruction, normalizeText, splitSentences } from "./text";

export type Evidence =
  /** posting marks the job the person chose, as the company published it. */
  | { kind: "company"; text: string; evidenceChunkId: string; posting?: boolean }
  | { kind: "candidate"; text: string; portfolioRecordId: string };

export type CheckedText = { subject: string; body: string; sentences: DraftSentence[]; removed: RemovedSentence[] };

const verdicts = z.object({
  results: z.array(z.object({
    id: z.string(),
    verdict: z.enum(["supported", "unsupported", "no_fact"]),
    evidence: z.array(z.string()),
  })),
});

const instructions = "You check an email from a job seeker to a company before it is sent. evidence holds quotes from the company's own pages "
  + "(kind company) and statements the job seeker approved about themselves (kind candidate). Judge every sentence separately. "
  + "no_fact: the sentence only greets, thanks, asks a question, makes a request, or states a wish, an intention or an interest, and contains no claim "
  + "about the company or about the job seeker's past, skills, education or work. "
  + "supported: every claim in the sentence, including claims inside praise such as 'your work on X', follows directly from the evidence. "
  + "A sentence may join facts with a wish or an interest ('I am a student interested in the role'): then judge only its facts. "
  + "role, when given, is the position the job seeker wants. A subject or sentence that only names it as what they are interested in or apply for is no_fact, "
  + "also when no evidence mentions it. Saying that the company has, offers or is hiring for it is a claim about the company. "
  + "List the ids of all evidence that is needed. A claim about the job seeker needs candidate evidence. A claim about the company needs company evidence. "
  + "unsupported: anything else, including claims that exaggerate, generalise or combine evidence into something new, conclusions about the company "
  + "('this shows you care about quality', 'you are a product-focused team', 'bu, çalışma şekliniz hakkında net bir fikir veriyor'), claims you know to be true from elsewhere, "
  + "when or how long something happened if the evidence does not say so ('last term', 'recently', 'for years'), what the job seeker learned, gained or felt during past work, what they are good at or most comfortable with, "
  + "and things the job seeker says they did, such as following the company, reading its pages, or finding or not finding an opening. "
  + "Evidence with source job posting proves that the company is hiring for that job. "
  + "The sentence may be in another language than the evidence. Return one result for every sentence id.";

const figures = (value: string) => value.match(/\d+(?:[.,]\d+)*/g)?.map((item) => item.replace(/[.,]/g, "")) ?? [];
const words = (value: string) => new Set(foldWords(normalizeText(value)).match(/[\p{L}\p{N}+#]+/gu) ?? []);
const hiringClaim = /\b(?:(?:is|are|re|currently|now|actively) hiring|hiring (?:for|an?|new|more)\b|recruiting for|open (?:role|position|vacanc)|opening for|vacanc(?:y|ies))|ise al[iı]m yap|acik pozisyon|aradiginiz/;

/** Names written in the middle of a sentence. The first word is capitalised anyway. */
function namesIn(sentence: string): string[] {
  const tokens = sentence.match(/[\p{L}\p{N}+#]+(?:['.-][\p{L}\p{N}+#]+)*/gu) ?? [];
  return tokens.slice(1).filter((token) => /^\p{Lu}/u.test(token) && token.length > 1 && !/^I(?:'\p{L}+)?$/u.test(token))
    // Turkish adds endings after an apostrophe: "Docker'da".
    .map((token) => token.replace(/'\p{L}+$/u, ""));
}

/** "Last term" or "recently" turns a true statement into an invented one. */
const timing = /\b(?:recently|lately|last (?:year|month|week|term|semester|summer|winter)|this (?:year|month|term|semester|summer)|for (?:many |several |a few )?(?:years|months)|long time|years ago|months ago|gecen (?:yil|ay|hafta|donem|yaz|sene)|gectigimiz|kisa sure once|yakin zamanda|gecenlerde|son zamanlarda|uzun suredir|uzun zamandir|yillardir|aylardir|bu (?:yil|donem|yaz))\b/;

/** A blank such as "[your name]" must never reach a real person. */
const placeholder = /\[[^\]\n]{0,60}\]|\{\{?[^}\n]{0,60}\}|<[\p{L} _-]{2,40}>|_{3,}/u;
const link = /https?:\/\/|www\.|\S+@\S+/i;

/** "It is built on Lucene" says nothing once the sentence that named it is gone. "This year" and "bu yil" point at no sentence. */
const pointsBack = {
  en: /^(?:it|its|they|their|(?:this|these|that|those)(?! (?:year|month|week|term|semester|summer|winter|spring|autumn)\b))\b/,
  tr: /^(?:bu(?! (?:yil|ay|hafta|donem|yaz|kis|bahar)\b)|bun(?:u|un|a|da|dan|lar\p{L}*)|onun|onlar\p{L}*|o)(?!\p{L})/u,
} as const;

/** What a second model reading must not be able to wave through. */
function contradicts(sentence: string, cited: Evidence[], known: Set<string>): boolean {
  const text = cited.map((item) => item.text).join(" ");
  const citedFigures = new Set(figures(text));
  const isQuestion = /\?\s*$/.test(sentence);
  if (!(isQuestion && !cited.length) && figures(sentence).some((figure) => !citedFigures.has(figure) && !known.has(figure))) return true;
  if (hiringClaim.test(foldWords(sentence)) && !cited.some((item) => item.kind === "company")) return true;
  if (cited.some((item) => item.kind === "candidate") && timing.test(foldWords(sentence)) && !timing.test(foldWords(text))) return true;
  const evidenceWords = words(text);
  // "LLM" is proven by "LLMs", and "Avrupa" by "Europe".
  const proven = (word: string) => known.has(word) || [word, word + "s", word.replace(/s$/, ""), ...sameRegion(word)].some((form) => evidenceWords.has(form));
  return namesIn(sentence).some((name) => [...words(name)].some((word) => !proven(word)));
}

/**
 * Keeps a sentence only when it states no fact, or when saved evidence proves
 * it. A fact that points at a removed sentence goes with it. Used for generated drafts and again after every edit. If the check cannot
 * run, it throws and nothing is saved.
 */
export async function checkText(llm: Llm, input: {
  subject: string; body: string; language: "en" | "tr"; evidence: Evidence[];
  /** Words the sentence may use without evidence: names of the people, company and role. */
  known: string[];
  /** The position the person wants. Without it the model may take the title for a claim about an opening. */
  role?: string | null;
  /** Lines written by the app itself, such as the greeting and the signature. */
  fixedLines: string[];
}): Promise<CheckedText> {
  const evidence = new Map(input.evidence.map((item, index) => ["e" + (index + 1), item]));
  const fixed = new Set(input.fixedLines.map(normalizeText));
  const known = words(input.known.join(" "));
  const lines = input.body.replace(/\r\n?/g, "\n").split("\n").map((line) =>
    !line.trim() || fixed.has(normalizeText(line)) ? line.trim() : splitSentences(line.trim(), input.language, known));
  const subject = normalizeText(input.subject);
  const all = [subject, ...lines.flatMap((line) => typeof line === "string" ? [] : line)];
  const { results } = await llm.json({
    instructions, schema: verdicts, schemaName: "sentence_checks", maxTokens: 4_000,
    data: {
      ...(input.role ? { role: input.role } : {}),
      evidence: [...evidence].map(([id, item]) => ({ id, kind: item.kind, text: item.text, ...(item.kind === "company" && item.posting ? { source: "job posting" } : {}) })),
      sentences: all.map((text, index) => ({ id: "s" + index, text })),
    },
  });
  const byId = new Map(results.map((result) => [result.id, result]));

  const sentences: DraftSentence[] = [];
  const removed: RemovedSentence[] = [];
  let beforeKept = true;
  const keep = all.map((text, index) => {
    const result = byId.get("s" + index);
    const cited = [...new Set(result?.evidence ?? [])].flatMap((id) => evidence.get(id) ?? []);
    const support = result?.verdict === "supported" ? cited : [];
    const accepted = result !== undefined && result.verdict !== "unsupported" && (result.verdict === "no_fact" || support.length > 0)
      && !contradicts(text, support, known) && !looksLikeInstruction(text);
    const blank = placeholder.test(text);
    if (!accepted || blank || link.test(text)) {
      removed.push({ text, reason: blank ? "placeholder" : link.test(text) ? "link" : "no_evidence" });
      return beforeKept = false;
    }
    // The subject line is not the sentence before the first one.
    if (index > 1 && !beforeKept && support.length && pointsBack[input.language].test(foldWords(text))) {
      removed.push({ text, reason: "unclear" });
      return false;
    }
    beforeKept = true;
    if (support.length) {
      sentences.push({ text, sources: support.map((item) => item.kind === "company"
        ? { kind: item.kind, evidenceChunkId: item.evidenceChunkId, quote: cutText(item.text, 600) }
        : { kind: item.kind, portfolioRecordId: item.portfolioRecordId, quote: item.text }) });
    }
    return true;
  });

  let index = 1;
  const body = lines.flatMap((line) => {
    if (typeof line === "string") return [line];
    const text = line.filter(() => keep[index++]).join(" ");
    return text ? [text] : [];
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { subject: keep[0] ? subject : "", body, sentences, removed };
}
