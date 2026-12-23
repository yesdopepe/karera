import { and, asc, desc, eq, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";

import type { Database } from "../db/client";
import { companies, evidenceChunks, jobs, jobVersions, sourceSnapshots } from "../db/schema";
import { chunkBlocks } from "./page-text";
import type { SitePage } from "./read-site";
import type { CompanySite } from "./site";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type StoredChunk = { id: string; text: string };
export type StoredPage = { snapshotId: string; url: string; kind: string; title: string; readAt: string; chunks: StoredChunk[] };

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** The same text at the same address is one snapshot, so evidence ids stay stable. */
async function saveSnapshot(tx: Transaction, input: {
  type: "company_official" | "job_board"; url: string; title: string; readAt: string; chunks: string[];
  companyId: string | null; jobId: string | null; metadata: Record<string, unknown>;
}): Promise<StoredPage> {
  const content = input.chunks.join("\n\n");
  const contentHash = sha256(content);
  await tx.insert(sourceSnapshots).values({
    type: input.type, url: input.url, title: input.title, content, contentHash, companyId: input.companyId, jobId: input.jobId,
    fetchedAt: new Date(input.readAt), metadata: input.metadata,
  }).onConflictDoNothing({ target: [sourceSnapshots.url, sourceSnapshots.contentHash] });
  const [snapshot] = await tx.select({ id: sourceSnapshots.id }).from(sourceSnapshots)
    .where(and(eq(sourceSnapshots.url, input.url), eq(sourceSnapshots.contentHash, contentHash))).for("update");
  if (!snapshot) throw new Error("Evidence snapshot was not saved");
  await tx.insert(evidenceChunks).values(input.chunks.map((text, ordinal) => ({
    sourceSnapshotId: snapshot.id, ordinal, text, contentHash: sha256(text),
  }))).onConflictDoNothing({ target: [evidenceChunks.sourceSnapshotId, evidenceChunks.ordinal] });
  const chunks = await tx.select({ id: evidenceChunks.id, text: evidenceChunks.text }).from(evidenceChunks)
    .where(eq(evidenceChunks.sourceSnapshotId, snapshot.id)).orderBy(asc(evidenceChunks.ordinal));
  if (chunks.length !== input.chunks.length || chunks.some(({ text }, index) => text !== input.chunks[index])) {
    throw new Error("Stored evidence does not match the page that was read");
  }
  return { snapshotId: snapshot.id, url: input.url, kind: String(input.metadata.kind), title: input.title, readAt: input.readAt, chunks };
}

export function savePage(db: Database, companyId: string, page: SitePage) {
  return db.transaction((tx) => saveSnapshot(tx, {
    type: "company_official", url: page.url, title: page.title, readAt: page.fetchedAt, chunks: page.chunks, companyId, jobId: null,
    metadata: { extraction: "page-text/v1", kind: page.kind, responseSha256: page.responseSha256 },
  }));
}

/** The company name as its own site prints it. */
export function companyName(page: Pick<SitePage, "text" | "title">, host: string): string {
  const label = host.split(".")[0]!;
  const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const candidates = [page.text.siteName, ...page.title.split(/\s*[|\u2013\u2014\u00b7:]\s*|\s+-\s+/)]
    .flatMap((value) => value?.trim() ? [value.trim()] : []);
  const match = candidates.find((value) => value.length <= 40 && !/^www\.|\.[a-z]{2,}$/i.test(value) && (compact(value).includes(compact(label)) || compact(label).includes(compact(value))));
  if (match) return match;
  // Otherwise use the spelling the page itself uses most, such as "iyzico".
  const spellings = new Map<string, number>();
  for (const [word] of page.text.visibleText.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (word.toLowerCase() === label) spellings.set(word, (spellings.get(word) ?? 0) + 1);
  }
  return [...spellings].sort((a, b) => b[1] - a[1])[0]?.[0] ?? label.charAt(0).toUpperCase() + label.slice(1);
}

export async function saveCompany(db: Database, site: CompanySite, name: string): Promise<{ id: string; name: string }> {
  const [company] = await db.insert(companies).values({ name, normalizedDomain: site.host, websiteUrl: site.url })
    .onConflictDoUpdate({ target: companies.normalizedDomain, set: { websiteUrl: site.url, updatedAt: new Date() } })
    .returning({ id: companies.id, name: companies.name });
  if (!company) throw new Error("Company was not saved");
  return company;
}

const jobContent = z.object({
  company: z.string().nullish(), title: z.string().min(1), location: z.string().nullish(), description: z.string().nullish(),
});
export type ResearchJob = { id: string; url: string; title: string; company: string | null; location: string | null; website: string | null };

const jobColumns = { id: jobs.id, url: jobs.canonicalUrl, normalized: jobVersions.normalized, website: companies.websiteUrl };
function jobView(row: { id: string; url: string; normalized: Record<string, unknown>; website: string | null }) {
  const content = jobContent.safeParse(row.normalized);
  if (!content.success) return null;
  const { title, company, location, description } = content.data;
  return { id: row.id, url: row.url, title, company: company ?? null, location: location ?? null, website: row.website, description: description ?? null };
}

export async function readJob(db: Pick<Database, "select">, jobId: string) {
  const [row] = await db.select(jobColumns).from(jobs)
    .innerJoin(jobVersions, eq(jobVersions.jobId, jobs.id)).leftJoin(companies, eq(companies.id, jobs.companyId))
    .where(eq(jobs.id, jobId)).orderBy(desc(jobVersions.updatedAt), desc(jobVersions.id)).limit(1);
  return row ? jobView(row) : null;
}

export async function searchJobs(db: Pick<Database, "select">, query: string): Promise<ResearchJob[]> {
  const latest = sql`${jobVersions.id} = (select v.id from job_versions v where v.job_id = ${jobs.id} order by v.updated_at desc, v.id desc limit 1)`;
  // Every word must appear, so "data gitlab" finds data roles at GitLab.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6).map((word) => "%" + word.replace(/[\\%_]/g, "\\$&") + "%");
  const haystack = sql`lower(concat_ws(' ', ${jobVersions.normalized}->>'title', ${jobVersions.normalized}->>'company', ${jobVersions.normalized}->>'location'))`;
  const rows = await db.select(jobColumns).from(jobs)
    .innerJoin(jobVersions, and(eq(jobVersions.jobId, jobs.id), latest)).leftJoin(companies, eq(companies.id, jobs.companyId))
    .where(and(eq(jobs.isActive, true), ...words.map((word) => sql`${haystack} like ${word}`)))
    .orderBy(desc(jobs.lastSeenAt), asc(jobs.id)).limit(12);
  return rows.flatMap((row) => {
    const view = jobView(row);
    if (!view) return [];
    const { description: _description, ...job } = view;
    return [job];
  });
}

/** The saved posting becomes citable evidence next to the company's own pages. */
export function saveJobEvidence(db: Database, job: NonNullable<Awaited<ReturnType<typeof readJob>>>, companyId: string | null) {
  const heading = [job.title, job.company, job.location].filter(Boolean).join(" \u00b7 ");
  const chunks = chunkBlocks([heading, ...(job.description ?? "").split(/\n+/).map((line) => line.trim()).filter(Boolean)], { limit: 6 });
  return db.transaction((tx) => saveSnapshot(tx, {
    type: "job_board", url: job.url, title: heading.slice(0, 200), readAt: new Date().toISOString(), chunks, companyId, jobId: job.id,
    metadata: { extraction: "job-text/v1", kind: "job" },
  }));
}
