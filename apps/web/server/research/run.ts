import { and, eq, inArray } from "drizzle-orm";

import type { Database } from "../db/client";
import { companies, companyResearch } from "../db/schema";
import { LlmError, type Llm } from "../llm/client";
import { logger } from "../observability/logger";
import { safeFetch, type SafeFetch } from "../security/safe-fetch";
import { extractClaims } from "./claims";
import { saveContacts } from "./contacts";
import { companyName, readJob, saveCompany, saveJobEvidence, savePage, type StoredPage } from "./evidence-store";
import { officialContacts } from "./official-contacts";
import { readCompanySite } from "./read-site";
import { researchLlm } from "./research";
import { careersChannels, companySite } from "./site";

type Deps = { fetcher?: SafeFetch; llm?: Llm; signal?: AbortSignal; pauseMs?: number };

class ResearchRemoved extends Error {}

/** Reads one company. Safe to run twice: only a queued row is picked up. */
export async function runResearch(db: Database, researchId: string, deps: Deps = {}): Promise<void> {
  const [research] = await db.update(companyResearch).set({ status: "reading", updatedAt: new Date() })
    .where(and(eq(companyResearch.id, researchId), eq(companyResearch.status, "queued"))).returning();
  if (!research) return;
  const save = async (values: Partial<typeof companyResearch.$inferInsert>) => {
    const rows = await db.update(companyResearch).set({ ...values, updatedAt: new Date() })
      .where(and(eq(companyResearch.id, researchId), inArray(companyResearch.status, ["reading", "checking"]))).returning({ id: companyResearch.id });
    // The person deleted it, or their account, while pages were being read.
    if (!rows.length) throw new ResearchRemoved();
  };

  try {
    const site = companySite(research.website);
    if (typeof site === "string") return await save({ status: "failed", problem: "unreachable" });
    const stored: StoredPage[] = [];
    let company: Awaited<ReturnType<typeof saveCompany>> | null = null;
    const result = await readCompanySite(site, {
      fetcher: deps.fetcher ?? safeFetch, signal: deps.signal, pauseMs: deps.pauseMs,
      onPage: async (page) => {
        company ??= await saveCompany(db, site, companyName(page, site.host));
        stored.push(await savePage(db, company.id, page));
        await save({
          companyId: company.id,
          pages: stored.map(({ snapshotId, url, kind, title, readAt }) => ({ snapshotId, url, kind, title, readAt })),
        });
      },
    });
    if (!result.ok || !company) return await save({ status: "failed", problem: result.ok ? "no_text" : result.error });
    // Narrowing does not survive the callback above.
    const { id: companyId, name } = company as { id: string; name: string };

    const read = result.pages.map(({ url, kind, text }) => ({ url, kind, text }));
    await saveContacts(db, { userId: research.userId, companyId }, officialContacts(read, site.host));
    const channels = careersChannels(read.map(({ url, kind, text }) => ({ url, kind, links: text.links })), site.host);
    if (channels[0]) await db.update(companies).set({ careersUrl: channels[0].url, updatedAt: new Date() }).where(eq(companies.id, companyId));
    if (research.jobId) {
      const job = await readJob(db, research.jobId);
      if (job) stored.push(await saveJobEvidence(db, job, companyId));
    }
    await save({
      status: "checking", channels,
      pages: stored.map(({ snapshotId, url, kind, title, readAt }) => ({ snapshotId, url, kind, title, readAt })),
    });

    try {
      const claims = await extractWithOneRetry(deps.llm ?? researchLlm(db, research.userId), name, stored);
      await save({ status: "ready", claims, problem: claims.length ? null : "no_claims" });
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      // The pages and contacts are still useful, so keep them.
      logger.warn("research_claims_failed", { researchId, reason: error.code });
      await save({ status: "ready", problem: error.code === "limit_reached" ? "claims_limit" : "claims_unavailable" });
    }
  } catch (error) {
    if (error instanceof ResearchRemoved) return;
    logger.error("research_failed", { researchId, error });
    await db.update(companyResearch).set({ status: "failed", problem: "unexpected", updatedAt: new Date() })
      .where(and(eq(companyResearch.id, researchId), inArray(companyResearch.status, ["reading", "checking"])));
  }
}

async function extractWithOneRetry(llm: Llm, company: string, pages: StoredPage[]) {
  try {
    return await extractClaims(llm, company, pages);
  } catch (error) {
    if (!(error instanceof LlmError) || error.code === "limit_reached" || error.code === "not_configured") throw error;
    return extractClaims(llm, company, pages);
  }
}
