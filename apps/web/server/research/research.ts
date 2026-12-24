import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { auditEvents, campaigns, companies, companyResearch, contacts, jobs, messages, outreachDrafts } from "../db/schema";
import { createLlm, llmConfigured } from "../llm/client";
import { claimUsage } from "../llm/usage";
import { enqueue } from "../queue/client";
import { hashPayload } from "../security/payload-hash";
import { contactsOf, listContacts } from "./contacts";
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

/** Where a written email is now. "planned" is approved but has not left, "returned" came back. */
export type DraftStanding = "draft" | "in_campaign" | "planned" | "sending" | "sent" | "returned" | "unconfirmed" | "not_sent";
type SentMessage = Pick<typeof messages.$inferSelect, "status" | "bouncedAt">;
export function messageStanding({ status, bouncedAt }: SentMessage): Exclude<DraftStanding, "draft"> {
  if (bouncedAt) return "returned";
  switch (status) {
    case "draft": case "waiting_approval": return "in_campaign";
    case "queued": return "planned";
    case "sending": case "sent": return status;
    case "outcome_unknown": return "unconfirmed";
    case "failed": case "skipped": case "cancelled": return "not_sent";
  }
}

/** The written emails of several readings, newest first, and the campaign email to each contact that counts: one that left, then one that may still leave, then one that never left. The newest of these. */
export async function emailsOf(db: Pick<Database, "select" | "selectDistinctOn">, userId: string, researchIds: string[], contactIds: string[]) {
  if (!researchIds.length || !contactIds.length) return { drafts: [], emails: [] };
  const rows = await db.select({ draft: outreachDrafts, status: messages.status, bouncedAt: messages.bouncedAt }).from(outreachDrafts)
    .leftJoin(messages, and(eq(messages.campaignId, outreachDrafts.campaignId), eq(messages.contactId, outreachDrafts.contactId), eq(messages.sequence, 0)))
    .where(and(inArray(outreachDrafts.researchId, researchIds), inArray(outreachDrafts.contactId, contactIds))).orderBy(desc(outreachDrafts.updatedAt));
  // Also emails that were not written on this page, so nobody is written to twice by accident.
  const emails = await db.selectDistinctOn([messages.contactId], { contactId: messages.contactId, campaignId: messages.campaignId, status: messages.status, bouncedAt: messages.bouncedAt })
    .from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(and(eq(campaigns.userId, userId), eq(messages.sequence, 0), inArray(messages.contactId, contactIds)))
    .orderBy(messages.contactId, sql`case when ${messages.status} in ('failed', 'skipped', 'cancelled') then 2 when ${messages.status} in ('draft', 'waiting_approval') then 1 else 0 end`, desc(messages.createdAt));
  return {
    drafts: rows.map(({ draft, status, bouncedAt }) => ({ ...draft, standing: !draft.campaignId ? "draft" as const : status ? messageStanding({ status, bouncedAt }) : "not_sent" as const })),
    emails: emails.map(({ contactId, campaignId, ...message }) => ({ contactId, campaignId, standing: messageStanding(message) })),
  };
}

export async function viewResearch(db: Database, userId: string, researchId: string) {
  const row = await ownResearch(db, userId, researchId);
  if (!row) return null;
  const { research } = row;
  const contactList = research.companyId ? await listContacts(db, { userId, companyId: research.companyId }, research.roleTitle) : [];
  const { drafts, emails } = await emailsOf(db, userId, [researchId], contactList.map(({ id }) => id));
  const [job] = research.jobId ? await db.select({ url: jobs.canonicalUrl }).from(jobs).where(eq(jobs.id, research.jobId)) : [];
  return {
    id: research.id, website: research.website, host: new URL(research.website).hostname, company: row.company, roleTitle: research.roleTitle,
    jobId: research.jobId, jobUrl: job?.url ?? null, ...statusOf(research),
    pages: research.pages, claims: research.claims, channels: research.channels,
    contacts: contactList,
    drafts: drafts.map(({ id, contactId, language, tone, length, subject, body, revision, sentences, removed, campaignId, standing, updatedAt }) =>
      ({ id, contactId, language, tone, length, subject, body, revision, sentences, removed, campaignId, standing, updatedAt })),
    emails,
    facts: await listFacts(db, userId), canFindContacts: hunterConfigured(), canDraft: llmConfigured(),
  };
}
/** What the cards of a chat show about several companies. A chat asks for this every few seconds, so it takes five queries for any number of them. */
export async function researchCards(db: Database, userId: string, researchIds: string[]) {
  if (!researchIds.length) return [];
  const rows = await db.select({ research: companyResearch, company: companies.name }).from(companyResearch).leftJoin(companies, eq(companies.id, companyResearch.companyId))
    .where(and(eq(companyResearch.userId, userId), inArray(companyResearch.id, researchIds)));
  const companyIds = [...new Set(rows.flatMap(({ research }) => research.companyId ?? []))];
  const contactsFor = await contactsOf(db, userId, companyIds);
  const lists = rows.map((row) => ({ ...row, contacts: contactsFor(row.research.companyId, row.research.roleTitle) }));
  const { drafts, emails } = await emailsOf(db, userId, rows.map(({ research }) => research.id), [...new Set(lists.flatMap(({ contacts: list }) => list.map(({ id }) => id)))]);
  return lists.map(({ research, company, contacts: list }) => ({
    id: research.id, website: research.website, host: new URL(research.website).hostname, company, roleTitle: research.roleTitle, ...statusOf(research),
    pages: research.pages.length, claims: research.claims, contacts: list, drafts: drafts.filter(({ researchId }) => researchId === research.id), emails, canFindContacts: hunterConfigured(),
  }));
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
