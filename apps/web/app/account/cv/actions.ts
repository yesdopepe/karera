"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getServerSession } from "@/server/auth/session";
import { cvExtractionDisclosure, cvBlocks, extractCvFacts, type CandidateExtractionResult } from "@/server/cv/extract";
import { suggestedFacts } from "@/server/cv/suggestions";
import { db } from "@/server/db/client";
import { logger } from "@/server/observability/logger";
import { cvFactInput, factInput, maxFacts, type CvFactInput } from "@/server/research/fact-rules";
import { addFact, editFact, listFacts, newFacts, removeFact, saveCvFacts, type CandidateFact } from "@/server/research/facts";

import { isShareable } from "./shareable-text";

export type SuggestResult =
  | { ok: true; facts: CvFactInput[]; /** Found in the CV and saved before. */ known: number }
  | { ok: false; message: string };
export type FactsResult = { ok: true; facts: CandidateFact[] } | { ok: false; message: string };

const signedOut = { ok: false, message: "You are signed out. Sign in again to continue." } as const;
const refusals: Record<Exclude<CandidateExtractionResult["status"], "ready">, string> = {
  not_configured: "Reading a CV with AI is not set up here. You can add facts yourself.",
  rate_limited: "Your CV has been read as often as one day allows. Try again tomorrow, or add facts yourself.",
  provider_unavailable: "The AI model did not answer, so there are no suggestions. Try again, or add facts yourself.",
  unsupported_output: "The AI model gave facts that do not match the words of your CV, so Karera dropped them. Try again, or add facts yourself.",
  consent_required: "Press the button again to read your CV.",
  consent_stale: "Your session changed while the CV was read. Try again.",
  invalid_source: "Karera cannot use this text. Paste the part about your work instead.",
};

/** Sends exactly the text the person could see, once. The press on the button is the consent. Nothing is saved. */
export async function suggestFactsFromCv(input: { text: string; decision: "share-selected-text-once" }): Promise<SuggestResult> {
  const session = await getServerSession();
  if (!session) return signedOut;
  const { id, name } = session.user;
  const parsed = z.object({ text: z.string(), decision: z.literal("share-selected-text-once") }).strict().safeParse(input);
  if (!parsed.success) return { ok: false, message: refusals.consent_required };
  if (!isShareable(parsed.data.text, name)) return { ok: false, message: refusals.invalid_source };
  try {
    const source = { documentRevision: randomUUID(), blocks: cvBlocks(parsed.data.text) };
    const disclosure = cvExtractionDisclosure(source);
    if (!disclosure) return { ok: false, message: refusals.invalid_source };
    const result = await extractCvFacts({ ownerId: id, source, consent: { decision: parsed.data.decision, ...disclosure } }, {
      db, isConsentCurrent: async (owner) => (await getServerSession())?.user.id === owner,
    });
    if (result.status !== "ready") return { ok: false, message: refusals[result.status] };
    const found = suggestedFacts(result.records);
    const facts = await newFacts(db, id, found);
    return { ok: true, facts, known: found.length - facts.length };
  } catch {
    // The error may hold words of the CV, so it is not logged.
    logger.error("cv_facts_failed");
    return { ok: false, message: refusals.provider_unavailable };
  }
}

async function change(userId: string, run: () => Promise<string | null>): Promise<FactsResult> {
  try {
    const problem = await run();
    if (problem) return { ok: false, message: problem };
    revalidatePath("/account/settings/profile");
    return { ok: true, facts: await listFacts(db, userId) };
  } catch {
    logger.error("facts_change_failed");
    return { ok: false, message: "Your facts were not changed. Try again." };
  }
}

const wording = "Write one short line without contact details or links.";
const full = `You can keep ${maxFacts} facts. Remove some first.`;

export async function saveSuggestedFacts(facts: CvFactInput[]): Promise<FactsResult> {
  const session = await getServerSession();
  if (!session) return signedOut;
  const parsed = z.array(cvFactInput).min(1).max(maxFacts).safeParse(facts);
  if (!parsed.success) return { ok: false, message: "One of the facts cannot be saved. " + wording };
  return change(session.user.id, async () => {
    const result = await saveCvFacts(db, session.user.id, parsed.data);
    if (result.ok) return null;
    return result.room ? `There is room for ${result.room} more. Untick some, or remove saved facts first.` : full;
  });
}

export async function addOwnFact(text: string): Promise<FactsResult> {
  const session = await getServerSession();
  if (!session) return signedOut;
  const parsed = factInput.safeParse({ text });
  if (!parsed.success) return { ok: false, message: wording };
  return change(session.user.id, async () => await addFact(db, session.user.id, parsed.data.text) ? null : full);
}

export async function editSavedFact(factId: string, text: string): Promise<FactsResult> {
  const session = await getServerSession();
  if (!session) return signedOut;
  const parsed = z.object({ factId: z.uuid(), text: cvFactInput.shape.text }).safeParse({ factId, text });
  if (!parsed.success) return { ok: false, message: wording };
  return change(session.user.id, async () => await editFact(db, session.user.id, factId, parsed.data.text) ? null : "This fact was already removed. Reload the page.");
}

export async function removeSavedFact(factId: string): Promise<FactsResult> {
  const session = await getServerSession();
  if (!session) return signedOut;
  if (!z.uuid().safeParse(factId).success) return { ok: false, message: "This fact was already removed." };
  // Removing twice, for example in two tabs, ends in the same place.
  return change(session.user.id, async () => { await removeFact(db, session.user.id, factId); return null; });
}
