import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { auditEvents, campaigns, companies, companyResearch, contacts, jobs, outreachDrafts } from "../db/schema";
import { createLlm, llmConfigured } from "../llm/client";
import { claimUsage } from "../llm/usage";
import { enqueue } from "../queue/client";
import { hashPayload } from "../security/payload-hash";
import { listContacts } from "./contacts";
import { readJob, type Transaction } from "./evidence-store";
import { listFacts } from "./facts";
import { hunterConfigured } from "./hunter";
import { companySite, type SiteProblem } from "./site";

const day = 86_400;
/** A worker that stopped mid-way must not leave a page loading for ever. */
const staleAfterMs = 6 * 60_000;
const running = ["queued", "reading", "checking"] as const;

export const researchLlm = (db: Database, userId: string) =>
  createLlm({ claim: () => claimUsage(db, userId, { purpose: "research_model", limit: 80, windowSeconds: day }) });

export type StartInput = { website: string; jobId?: string; roleTitle?: string };
export type StartResult = { ok: true; researchId: string } | { ok: false; problem: SiteProblem | "job_not_found" | "limit_reached" };
type Enqueue = (researchId: string, tx: Transaction) => Promise<unknown>;
const enqueueResearch: Enqueue = (researchId, tx) => enqueue("research.company", { researchId }, { key: researchId, tx });

export async function startResearch(db: Database, userId: string, input: StartInput, send: Enqueue = enqueueResearch): Promise<StartResult> {
  const site = companySite(input.website);
  if (typeof site === "string") return { ok: false, problem: site };
  const job = input.jobId ? await readJob(db, input.jobId) : null;
  if (input.jobId && !job) return { ok: false, problem: "job_not_found" };
  const roleTitle = job?.title ?? (input.roleTitle?.trim() || null);
  return db.transaction(async (tx) => {
    // A double click, or two tabs, should open one reading of the same site.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${hashPayload(["research.start/v1", userId])}::text, 0))`);
    const [active] = await tx.select({ id: companyResearch.id }).from(companyResearch).where(and(
      eq(companyResearch.userId, userId), eq(companyResearch.website, site.url), inArray(companyResearch.status, [...running]),
      job ? eq(companyResearch.jobId, job.id) : isNull(companyResearch.jobId),
      roleTitle ? eq(companyResearch.roleTitle, roleTitle) : isNull(companyResearch.roleTitle),
      gt(companyResearch.updatedAt, new Date(Date.now() - staleAfterMs)),
    )).limit(1);
    if (active) return { ok: true, researchId: active.id } as const;
    if (!await claimUsage(tx, userId, { purpose: "research_company", limit: 15, windowSeconds: day })) {
      return { ok: false, problem: "limit_reached" } as const;
    }
    const [research] = await tx.insert(companyResearch).values({ userId, website: site.url, jobId: job?.id ?? null, roleTitle })
      .returning({ id: companyResearch.id });
    if (!research) throw new Error("Research was not saved");
    await tx.insert(auditEvents).values({ userId, eventType: "research.started", outcome: "success", metadata: { researchId: research.id } });
    await send(research.id, tx);
    return { ok: true, researchId: research.id } as const;
  });
}

const isStale = (row: { status: string; updatedAt: Date }) =>
  running.some((status) => status === row.status) && row.updatedAt.getTime() < Date.now() - staleAfterMs;
const statusOf = (row: typeof companyResearch.$inferSelect) => isStale(row)
  ? { status: "failed" as const, problem: "stopped" } : { status: row.status, problem: row.problem };

export async function ownResearch(db: Database | Transaction, userId: string, researchId: string) {
  const [row] = await db.select({ research: companyResearch, company: companies.name, host: companies.normalizedDomain }).from(companyResearch)
    .leftJoin(companies, eq(companies.id, companyResearch.companyId))
    .where(and(eq(companyResearch.id, researchId), eq(companyResearch.userId, userId)));
  return row ?? null;
}

export async function viewResearch(db: Database, userId: string, researchId: string) {
  const row = await ownResearch(db, userId, researchId);
  if (!row) return null;
  const { research } = row;
  const contactList = research.companyId ? await listContacts(db, { userId, companyId: research.companyId }, research.roleTitle) : [];
  const drafts = await db.select({
    id: outreachDrafts.id, contactId: outreachDrafts.contactId, language: outreachDrafts.language, tone: outreachDrafts.tone, length: outreachDrafts.length, subject: outreachDrafts.subject,
    body: outreachDrafts.body, revision: outreachDrafts.revision, sentences: outreachDrafts.sentences, removed: outreachDrafts.removed,
    campaignId: outreachDrafts.campaignId, updatedAt: outreachDrafts.updatedAt,
  }).from(outreachDrafts).where(eq(outreachDrafts.researchId, researchId)).orderBy(desc(outreachDrafts.updatedAt));
  const [job] = research.jobId ? await db.select({ url: jobs.canonicalUrl }).from(jobs).where(eq(jobs.id, research.jobId)) : [];
  return {
    id: research.id, website: research.website, host: new URL(research.website).hostname, company: row.company, roleTitle: research.roleTitle,
    jobId: research.jobId, jobUrl: job?.url ?? null, ...statusOf(research),
    pages: research.pages, claims: research.claims, channels: research.channels,
    contacts: contactList, drafts: drafts.filter((draft) => contactList.some(({ id }) => id === draft.contactId)),
    facts: await listFacts(db, userId), canFindContacts: hunterConfigured(), canDraft: llmConfigured(),
  };
}
export type ResearchView = NonNullable<Awaited<ReturnType<typeof viewResearch>>>;

export async function listResearch(db: Database, userId: string) {
  const rows = await db.select({ research: companyResearch, company: companies.name }).from(companyResearch)
    .leftJoin(companies, eq(companies.id, companyResearch.companyId))
    .where(eq(companyResearch.userId, userId)).orderBy(desc(companyResearch.createdAt), desc(companyResearch.id)).limit(10);
  return rows.map(({ research, company }) => ({
    id: research.id, title: company ?? new URL(research.website).hostname, roleTitle: research.roleTitle,
    status: statusOf(research).status, createdAt: research.createdAt.toISOString(),
  }));
}

/** Drafts that are checked but not in a campaign yet, for the assistant's reminder list. */
export async function unsavedDrafts(db: Database, userId: string, limit = 10) {
  const rows = await db.select({ researchId: outreachDrafts.researchId, title: outreachDrafts.subject }).from(outreachDrafts)
    .innerJoin(companyResearch, eq(companyResearch.id, outreachDrafts.researchId))
    .innerJoin(contacts, eq(contacts.id, outreachDrafts.contactId))
    .where(and(eq(companyResearch.userId, userId), isNull(outreachDrafts.campaignId),
      or(isNull(contacts.expiresAt), gt(contacts.expiresAt, new Date()))))
    .orderBy(desc(outreachDrafts.updatedAt), desc(outreachDrafts.id)).limit(limit + 1);
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

export function draftCampaigns(db: Database, userId: string) {
  return db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns)
    .where(and(eq(campaigns.userId, userId), eq(campaigns.status, "draft")))
    .orderBy(desc(campaigns.updatedAt), desc(campaigns.id)).limit(20);
}

/** Removes the reading and its unsaved drafts. Campaigns and saved contacts stay. */
export async function removeResearch(db: Database, userId: string, researchId: string) {
  const rows = await db.delete(companyResearch)
    .where(and(eq(companyResearch.id, researchId), eq(companyResearch.userId, userId))).returning({ id: companyResearch.id });
  return rows.length > 0;
}
