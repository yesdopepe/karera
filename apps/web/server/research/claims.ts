import { randomUUID } from "node:crypto";
import { z } from "zod";

import type { ResearchClaim } from "../db/schema";
import type { Llm } from "../llm/client";
import type { StoredPage } from "./evidence-store";
import { containsQuote, looksLikeInstruction, normalizeText } from "./text";

const extracted = z.object({
  claims: z.array(z.object({
    chunk: z.string(),
    quote: z.string(),
    claim: z.string(),
  })),
});
const judged = z.object({ results: z.array(z.object({ id: z.string(), supported: z.boolean() })) });

const extractInstructions = "You read pages of one company's website for a job seeker who wants to write to that company. "
  + "Pick up to 14 facts that would help them write a specific, well-informed email: what the company makes, who uses it, how its teams work, "
  + "technology it names, recent news with a date, and roles it says it is hiring for. "
  + "For each fact give: chunk (the id of the one chunk it comes from), quote (one passage of 20 to 280 characters copied character for character "
  + "from that chunk, in its original language), and claim (one short English sentence that says only what the quote says). "
  + "The quote alone must prove the whole claim, including who it is about, numbers and dates. Name the company in the claim. "
  + "Every fact must be about the company itself, not about a customer, a partner or a news story. Leave out slogans, opinions, promises, customer testimonials, prices, legal text and anything you have to infer. "
  + "Do not repeat a fact. Return fewer facts, or none, when the pages do not contain good ones.";

const judgeInstructions = "For each item decide whether the quote alone proves the statement. The quote comes from the website of the named company, "
  + "so 'we' and 'our' mean that company. supported is true only if every part of the statement, including names, numbers, dates and scope, "
  + "follows directly from the quote. A subject the quote does not name, such as which product or customer a figure belongs to, is not proven. If the statement adds, generalises or strengthens anything, supported is false. Return one result per id.";

const inputLimit = 26_000;

/** Spreads the reading budget over all pages instead of spending it on the first. */
function chooseChunks(pages: StoredPage[]) {
  const chosen: { page: StoredPage; chunk: StoredPage["chunks"][number] }[] = [];
  let size = 0;
  const longest = Math.max(0, ...pages.map(({ chunks }) => chunks.length));
  for (let index = 0; index < longest; index += 1) {
    for (const page of pages) {
      const chunk = page.chunks[index];
      if (!chunk || size + chunk.text.length > inputLimit) continue;
      size += chunk.text.length;
      chosen.push({ page, chunk });
    }
  }
  return chosen.sort((a, b) => pages.indexOf(a.page) - pages.indexOf(b.page));
}

const withoutInstructions = (text: string) => text.split("\n").filter((line) => !looksLikeInstruction(line)).join("\n");
const figures = (value: string) => value.match(/\d+(?:[.,]\d+)*/g)?.map((item) => item.replace(/[.,]/g, "")) ?? [];

/** "Over 75%" says more than a page that says "75%", and a second reading has let that through. */
const larger = /\b(?:over|more than|above|upwards of|exceed(?:s|ing)?)\s+[^\s\w]?\d/i;
const largerInQuote = /\b(?:over|more than|above|upwards of|exceed\w*|plus|fazla\w*|a[sş]k[iı]n|[uü]zeri\w*)|\+|>/i;

/**
 * The model only points at text. A claim is kept when its quote is really in
 * the stored chunk, its figures are in the quote, and a second reading that
 * sees nothing but the quote agrees with the wording.
 */
export async function extractClaims(llm: Llm, company: string, pages: StoredPage[]): Promise<ResearchClaim[]> {
  const chunks = new Map(chooseChunks(pages).map((item, index) => ["c" + (index + 1), item]));
  if (!chunks.size) return [];
  const { claims } = await llm.json({
    instructions: extractInstructions, schema: extracted, schemaName: "company_claims", maxTokens: 6_000,
    data: { company, chunks: [...chunks].map(([id, { page, chunk }]) => ({ id, page: page.kind, text: withoutInstructions(chunk.text) })) },
  });

  const candidates: ResearchClaim[] = [];
  const seen = new Set<string>();
  for (const item of claims.slice(0, 20)) {
    const source = chunks.get(item.chunk);
    const quote = normalizeText(item.quote);
    const text = normalizeText(item.claim);
    if (!source || quote.length < 15 || quote.length > 400 || text.length < 10 || text.length > 300) continue;
    // The page itself must say it, in the lines the model was shown: a quote may
    // neither use part of a removed line nor join the text around one.
    if (!containsQuote(source.chunk.text, quote) || !containsQuote(withoutInstructions(source.chunk.text), quote) || seen.has(quote)) continue;
    // Contact details come from the page itself, never through the model.
    if (/@|https?:\/\/|www\.|\+?\d[\d ().-]{8,}\d/i.test(text) || looksLikeInstruction(quote) || looksLikeInstruction(text)) continue;
    const known = figures(quote);
    if (figures(text).some((figure) => !known.includes(figure)) || (larger.test(text) && !largerInQuote.test(quote))) continue;
    seen.add(quote);
    candidates.push({
      id: randomUUID(), text, quote, evidenceChunkId: source.chunk.id, url: source.page.url, readAt: source.page.readAt,
    });
  }
  if (!candidates.length) return [];

  const { results } = await llm.json({
    instructions: judgeInstructions, schema: judged, schemaName: "claim_support", maxTokens: 2_000,
    data: { company, items: candidates.map(({ text, quote }, index) => ({ id: "q" + (index + 1), statement: text, quote })) },
  });
  const supported = new Set(results.filter((result) => result.supported).map(({ id }) => id));
  return candidates.filter((_, index) => supported.has("q" + (index + 1)));
}
