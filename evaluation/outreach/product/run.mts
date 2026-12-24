// Runs company research and one draft for the 12 company and role cases with the real pages and the real model.
// Nothing is sent, and every person is invented. Printed addresses are counted by kind, never stored here.
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { db, pool } from "../../../apps/web/server/db/client";
import type { DraftSentence } from "../../../apps/web/server/db/schema";
import { createLlm } from "../../../apps/web/server/llm/client";
import { DraftError } from "../../../apps/web/server/research/draft";
import { createDraft } from "../../../apps/web/server/research/drafts";
import { addFact } from "../../../apps/web/server/research/facts";
import { mailboxName } from "../../../apps/web/server/research/official-contacts";
import { startResearch, viewResearch } from "../../../apps/web/server/research/research";
import { runResearch } from "../../../apps/web/server/research/run";
import { containsQuote } from "../../../apps/web/server/research/text";
import { summarize, type CampaignFaults, type Observation, type Statement } from "./scoring.mts";
import { countUsage } from "./usage.mts";

const load = async <T,>(path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8")) as T;
type Case = { annotation: { company: string; role: string; suitableChannels: { url: string }[] } };

const { counted, usage } = countUsage();
const product = createLlm({ claim: () => Promise.resolve(true), send: counted });

async function observe(id: string, website: string, { company, role }: Case["annotation"]): Promise<Observation> {
  const owner = { id: "q2-" + randomUUID(), name: "Deniz Example" };
  await pool.query(`insert into "user" (id, name, email) values ($1, $2, $3)`, [owner.id, owner.name, owner.id + "@example.com"]);
  try {
    await addFact(db, owner.id, "Built a REST API in TypeScript and PostgreSQL for a student housing service");
    await addFact(db, owner.id, "Third-year computer engineering student");
    const began = Date.now();
    const started = await startResearch(db, owner.id, { website, roleTitle: role }, () => Promise.resolve());
    if (!started.ok) throw new Error(id + ": " + started.problem);
    await runResearch(db, started.researchId, { llm: product });
    const view = await viewResearch(db, owner.id, started.researchId);
    if (!view) throw new Error(id + ": research is not readable");
    const observation: Observation = {
      id, company, role, status: view.status, problem: view.problem, seconds: Math.round((Date.now() - began) / 1_000), pagesRead: view.pages.length,
      statements: [], draft: "not_written", draftProblem: null, removedSentences: 0, wrongQuotes: { judged: 0, rejected: 0 }, humanSuitable: null,
      suggestions: [
        ...view.contacts.map((contact) => ({ kind: "contact" as const, label: mailboxName(contact.email) ?? "A person's address", url: contact.sourceUrl })),
        ...view.channels.map(({ label, url }) => ({ kind: "channel" as const, label, url })),
      ],
    };
    const chunkText = async (ids: string[]) => {
      const { rows } = await pool.query<{ id: string; text: string }>("select id, text from evidence_chunks where id = any($1::uuid[])", [ids]);
      return new Map(rows.map((row) => [row.id, row.text]));
    };
    const claimChunks = await chunkText(view.claims.map(({ evidenceChunkId }) => evidenceChunkId));
    observation.statements.push(...view.claims.map((claim, index): Statement => ({
      id: `${id}:research:${index + 1}`, from: "research", text: claim.text, quotes: [claim.quote], url: claim.url,
      quotesInSavedPage: containsQuote(claimChunks.get(claim.evidenceChunkId) ?? "", claim.quote), model: null, human: null,
    })));

    if (view.status === "ready" && view.claims.length) {
      const { rows: [contact] } = await pool.query<{ id: string }>(`insert into contacts (user_id, company_id, name, email, discovery_source)
        select user_id, company_id, 'Sam Sample', 'sam@example.com', 'user' from company_research where id = $1 returning id`, [started.researchId]);
      try {
        const result = await createDraft(db, product, owner, { researchId: started.researchId, contactId: contact!.id, options: { language: "en", tone: "direct", length: "short" } });
        if (!result.ok) observation.draftProblem = result.problem;
        else {
          const { rows: [draft] } = await pool.query<{ sentences: DraftSentence[]; removed: unknown[] }>("select sentences, removed from outreach_drafts where id = $1", [result.value]);
          observation.draft = "written";
          observation.removedSentences = draft!.removed.length;
          const sentences = draft!.sentences.map(({ text, sources }) => ({ text, sources: sources.flatMap((source) => source.kind === "company" ? [source] : []) })).filter(({ sources }) => sources.length);
          const saved = await chunkText(sentences.flatMap(({ sources }) => sources.map(({ evidenceChunkId }) => evidenceChunkId)));
          observation.statements.push(...sentences.map(({ text, sources }, index): Statement => ({
            id: `${id}:draft:${index + 1}`, from: "draft", text, quotes: sources.map(({ quote }) => quote), url: view.claims.find(({ evidenceChunkId }) => evidenceChunkId === sources[0]!.evidenceChunkId)?.url ?? null,
            quotesInSavedPage: sources.every(({ evidenceChunkId, quote }) => containsQuote(saved.get(evidenceChunkId) ?? "", quote)), model: null, human: null,
          })));
        }
      } catch (error) {
        observation.draftProblem = error instanceof DraftError ? error.code : error instanceof Error ? error.message : "failed";
      }
    }
    return observation;
  } finally {
    await pool.query(`delete from "user" where id = $1`, [owner.id]);
  }
}

const targets = (await load<{ id: string; website: string }[]>("targets.json")).filter(({ id }) => process.argv.length < 3 || process.argv.includes(id));
const observations: Observation[] = [];
const channels: Record<string, string[]> = {};
try {
  for (const { id, website } of targets) {
    const { annotation } = await load<Case>(`../public-cases/${id}.json`);
    channels[id] = annotation.suitableChannels.map(({ url }) => url);
    const seen = await observe(id, website, annotation);
    observations.push(seen);
    console.log(id, seen.status, seen.problem ?? "", `${seen.seconds}s`, seen.statements.length, "statements;", seen.draft, seen.draftProblem ?? "", seen.suggestions.map(({ label, url }) => `${label} ${url}`));
  }
} finally {
  await pool.end();
}
const faults = await load<CampaignFaults>("../../campaign/results.json").catch(() => null);
const summary = summarize(observations, channels, faults);
console.log(JSON.stringify({ summary, usage }, null, 2));
// A partial run is for trying things out and is never recorded.
if (process.argv.length < 3) {
  await writeFile(new URL("results.json", import.meta.url), JSON.stringify({
    ranAt: new Date().toISOString(), model: product.model, usage,
    note: "No person has reviewed these. Fill human and humanSuitable, then run rescore.mts.", summary, labelledChannels: channels, observations,
  }, null, 1) + "\n");
}
