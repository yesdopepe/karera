import { z } from "zod";

import type { Llm } from "../llm/client";
import { checkText, type CheckedText, type Evidence } from "./claim-check";
import { cutText, normalizeText } from "./text";

export const draftOptions = z.object({
  language: z.enum(["en", "tr"]),
  tone: z.enum(["direct", "warm", "formal"]),
  length: z.enum(["short", "medium"]),
}).strict();
export type DraftOptions = z.infer<typeof draftOptions>;

const written = z.object({ subject: z.string(), paragraphs: z.array(z.string()) });
const tones = {
  direct: "plain and direct", warm: "warm and personal, without flattery", formal: "polite and formal",
} as const;
const lengths = { short: "50 to 80 words in 2 paragraphs", medium: "100 to 140 words in 3 paragraphs" } as const;

const instructions = "You write the middle of a first email from a job seeker to a company. Write like a thoughtful person, in the requested language, tone and length. "
  + "The reader should see at once why this person writes to this company. Use one or two of the most specific facts from company, stated in their own sentences, and choose the ones closest to what the job seeker has done. "
  + "Facts about the company may only come from company and job_posting, facts about the job seeker only from candidate. Keep each fact as modest as its source: do not add, combine, "
  + "generalise or estimate anything, and do not say when something happened, what it taught them, what they enjoy, feel or are good at, or how they came across the company. Do not draw conclusions about the company from a fact ('which shows that you ...'). If candidate is empty, do not describe the job seeker's background at all. "
  + "Say which role they are interested in when one is given, but do not claim the company is hiring for it unless there is a job_posting. "
  + "End with one easy question or request. Put each fact in its own short sentence. Every sentence must still make sense if the one before it is taken out, so do not start with words such as 'also', 'this' or 'ayrıca'. "
  + "Do not write sentences that only comment on a fact or connect it to the job seeker. Copy names of places, products and organisations exactly as the source spells them, also in Turkish ('Nuremberg', not 'Nürnberg'). "
  + "rejected, when present, lists sentences from an earlier attempt that the sources did not prove: leave out what they add. "
  + "Do not write a greeting, a sign-off, a signature, placeholders, links, exclamation marks, or phrases such as 'I hope this finds you well', 'I was impressed' or 'passionate'. "
  + "subject: at most 9 words, specific, without a colon.";

/** Written by the app, not the model, so the person's name is never sent to it. */
export function letterFrame(input: { language: "en" | "tr"; contactName: string | null; company: string; sender: string }) {
  const { language, contactName, company, sender } = input;
  return language === "tr"
    ? { greeting: contactName ? `Merhaba ${contactName},` : `Merhaba ${company} ekibi,`, closing: "Saygılarımla,", signature: sender }
    : { greeting: contactName ? `Hello ${contactName},` : `Hello ${company} team,`, closing: "Best regards,", signature: sender };
}

export type DraftContext = {
  company: string; roleTitle: string | null; language: "en" | "tr"; evidence: Evidence[];
  contactName: string | null; sender: string;
};

export function checkDraft(llm: Llm, context: DraftContext, text: { subject: string; body: string }): Promise<CheckedText> {
  const frame = letterFrame(context);
  return checkText(llm, {
    ...text, language: context.language, evidence: context.evidence,
    known: [context.company, context.roleTitle ?? "", context.contactName ?? "", context.sender],
    fixedLines: [frame.greeting, frame.closing, frame.signature],
  });
}

export class DraftError extends Error {
  constructor(readonly code: "nothing_supported" | "no_evidence", readonly rejected: string[] = []) {
    super("Draft failed: " + code);
    this.name = "DraftError";
  }
}

/** The check sometimes removes every company fact. A second wording usually passes. */
export async function writeDraft(llm: Llm, context: DraftContext, options: DraftOptions): Promise<CheckedText> {
  try {
    return await writeOnce(llm, context, options);
  } catch (error) {
    if (!(error instanceof DraftError) || error.code !== "nothing_supported") throw error;
    return writeOnce(llm, context, options, error.rejected);
  }
}

/** The app greets by itself, so a second "Merhaba," from the model is dropped. */
function withoutGreeting(text: string, language: "en" | "tr"): string {
  const rest = text.replace(/^(?:merhaba|selam|hello|hi)\b[^,.!?]{0,40}[,!]\s*/i, "");
  return rest === text ? text : rest.charAt(0).toLocaleUpperCase(language) + rest.slice(1);
}

async function writeOnce(llm: Llm, context: DraftContext, options: DraftOptions, rejected: string[] = []): Promise<CheckedText> {
  const company = context.evidence.flatMap((item) => item.kind === "company" && !item.posting ? [item] : []);
  const posting = context.evidence.flatMap((item) => item.kind === "company" && item.posting ? [item.text] : []);
  if (!company.length) throw new DraftError("no_evidence");
  const frame = letterFrame(context);
  const letter = await llm.json({
    instructions, schema: written, schemaName: "outreach_email", maxTokens: 2_000, temperature: 0.4,
    data: {
      language: options.language === "tr" ? "Turkish" : "English", tone: tones[options.tone], length: lengths[options.length],
      company_name: context.company, role: context.roleTitle, company: company.map(({ text }) => text), ...(posting.length ? { job_posting: posting } : {}),
      candidate: context.evidence.filter((item) => item.kind === "candidate").map(({ text }) => text),
      ...(rejected.length ? { rejected } : {}),
    },
  });
  const paragraphs = letter.paragraphs.map((text) => withoutGreeting(normalizeText(text), options.language)).filter(Boolean).slice(0, 6);
  const checked = await checkDraft(llm, context, {
    subject: cutText(letter.subject, 160),
    body: [frame.greeting, ...paragraphs, frame.closing + "\n" + frame.signature].join("\n\n"),
  });
  // A letter that says nothing specific about the company is not worth sending.
  const specific = new Set(company.map(({ evidenceChunkId }) => evidenceChunkId));
  if (!checked.sentences.some(({ sources }) => sources.some((source) => source.kind === "company" && specific.has(source.evidenceChunkId)))) {
    throw new DraftError("nothing_supported", checked.removed.map(({ text }) => text));
  }
  const fallback = options.language === "tr" ? "ile iletişim" : "Getting in touch with ";
  return { ...checked, subject: checked.subject || (options.language === "tr" ? `${context.company} ${fallback}` : fallback + context.company) };
}
