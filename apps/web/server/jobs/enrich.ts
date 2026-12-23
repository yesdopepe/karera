import { sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { createLlm, llmConfigured, LlmError, type Llm } from "../llm/client";
import { claimUsage } from "../llm/usage";
import { logger } from "../observability/logger";
import { embeddingModel, embeddingText, type Embed } from "./embedder";
import { extractFeatures, extractionVersion } from "./extract";
import { matchProfile } from "./match";
import { postingText, type JobContent } from "./posting";

type PendingJob = { version_id: string; normalized: JobContent };
export type Limits = { signal?: AbortSignal; deadline?: number };
const stop = ({ signal, deadline }: Limits) => signal?.aborted === true || (deadline !== undefined && Date.now() > deadline);

/** Embeds open jobs whose current version has no vector yet. */
export async function embedJobs(db: Database, embed: Embed, limits: Limits = {}): Promise<number> {
  let done = 0;
  while (!stop(limits)) {
    const { rows } = await db.execute<PendingJob>(sql`
      select v.id as version_id, v.normalized from jobs j join job_versions v on v.id = j.current_version_id
      left join job_embeddings e on e.job_version_id = v.id and e.model = ${embeddingModel}
      where j.is_active and e.id is null order by j.posted_at desc nulls last, j.id limit 8`);
    if (!rows.length) break;
    const vectors = await embed(rows.map((row) => embeddingText(row.normalized)), "passage");
    const values = rows.map((row, index) => ({ job_version_id: row.version_id, embedding: vectors[index] }));
    await db.execute(sql`insert into job_embeddings (job_version_id, model, embedding)
      select r.job_version_id, ${embeddingModel}, r.embedding
      from jsonb_to_recordset(${JSON.stringify(values)}::jsonb) as r(job_version_id uuid, embedding real[])
      join job_versions v on v.id = r.job_version_id
      on conflict (job_version_id, model) do nothing`);
    done += rows.length;
  }
  return done;
}

/** Profiles with a stored match that misses open jobs, or none at all. */
export async function refreshMatches(db: Database, embed: Embed, limits: Limits = {}): Promise<number> {
  const { rows } = await db.execute<{ id: string }>(sql`
    select p.candidate_profile_id as id from profile_embeddings p
    where p.model <> ${embeddingModel} or exists (
      select 1 from jobs j join job_embeddings e on e.job_version_id = j.current_version_id and e.model = ${embeddingModel}
      where j.is_active and not exists (select 1 from profile_matches m where m.candidate_profile_id = p.candidate_profile_id and m.job_id = j.id))
    order by p.updated_at limit 200`);
  let done = 0;
  for (const { id } of rows) {
    if (stop(limits)) break;
    await matchProfile(db, id, embed);
    done += 1;
  }
  return done;
}

export function extractionDailyLimit(env: Record<string, string | undefined> = process.env): number {
  const value = env.KARERA_JOB_EXTRACTION_DAILY_LIMIT?.trim();
  return value && /^\d{1,5}$/.test(value) ? Number(value) : 300;
}

const maxAttempts = 2;

/**
 * Reads facts from postings with a model, within a daily cap. Each version is
 * read once. Jobs people saved or that fit an approved profile go first, then
 * the newest, so the budget is spent where someone will look.
 */
export async function extractJobs(db: Database, options: Limits & { llm?: Llm; dailyLimit?: number; concurrency?: number } = {}) {
  const summary = { read: 0, failed: 0, stopped: null as null | LlmError["code"] };
  if (!options.llm && !llmConfigured()) return { ...summary, stopped: "not_configured" as const };
  const llm = options.llm ?? createLlm({
    timeoutMs: 90_000,
    claim: () => claimUsage(db, "system", { purpose: "job-extraction", limit: options.dailyLimit ?? extractionDailyLimit(), windowSeconds: 86_400 }),
  });
  while (!summary.stopped && !stop(options)) {
    const { rows } = await db.execute<PendingJob>(sql`
      with liked as (
        select job_id, max(1.0 / place) as weight from (
          select job_id, row_number() over (partition by candidate_profile_id order by score desc) as place from profile_matches
        ) ranked where place <= 200 group by job_id
      )
      select v.id as version_id, v.normalized from jobs j join job_versions v on v.id = j.current_version_id
      left join job_features f on f.job_version_id = v.id and f.extraction_version = ${extractionVersion}
      left join liked on liked.job_id = j.id
      where j.is_active and (f.id is null or (f.status = 'failed' and f.attempts < ${maxAttempts} and f.updated_at < now() - interval '1 hour'))
      order by exists (select 1 from job_marks m where m.job_id = j.id and m.mark = 'saved') desc,
        liked.weight desc nulls last, j.posted_at desc nulls last, j.id
      limit 24`);
    if (!rows.length) break;
    const queue = rows.slice();
    let unavailable = 0;
    await Promise.all(Array.from({ length: options.concurrency ?? 4 }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (summary.stopped || stop(options)) return;
        try {
          const { values, evidence } = await extractFeatures(llm, postingText(job.normalized));
          await saveReading(db, job.version_id, llm.model, "ok", values, evidence);
          summary.read += 1;
          unavailable = 0;
        } catch (error) {
          if (!(error instanceof LlmError)) throw error;
          if (error.code === "not_configured" || error.code === "limit_reached") { summary.stopped = error.code; return; }
          // An outage is not the posting's fault. Try again on a later run.
          if (error.code === "unavailable") {
            unavailable += 1;
            if (unavailable >= 3) summary.stopped = error.code;
            continue;
          }
          await saveReading(db, job.version_id, llm.model, "failed", null, {});
          summary.failed += 1;
        }
      }
    }));
    // Everything in this batch failed to reach the model, so another round would repeat it.
    if (unavailable) summary.stopped ??= "unavailable";
  }
  return summary;
}

type Values = Awaited<ReturnType<typeof extractFeatures>>["values"];
async function saveReading(db: Database, versionId: string, model: string, status: "ok" | "failed", values: Values | null, evidence: Record<string, string>) {
  await db.execute(sql`
    insert into job_features (job_version_id, extraction_version, model, status, work_mode, task_family, seniority, location_market, company_type, language, evidence)
    select v.id, ${extractionVersion}, ${model}, ${status}, ${values?.work_mode ?? null}, ${values?.task_family ?? null}, ${values?.seniority ?? null},
      ${values?.location_market ?? null}, ${values?.company_type ?? null}, ${values?.language ?? null}, ${JSON.stringify(evidence)}::jsonb
    from job_versions v where v.id = ${versionId}::uuid
    on conflict (job_version_id, extraction_version) do update set
      status = excluded.status, model = excluded.model, attempts = job_features.attempts + 1, work_mode = excluded.work_mode,
      task_family = excluded.task_family, seniority = excluded.seniority, location_market = excluded.location_market,
      company_type = excluded.company_type, language = excluded.language, evidence = excluded.evidence, updated_at = now()
    where job_features.status <> 'ok'`);
}

/** The scheduled background pass. Each part continues where the last run stopped. */
export async function enrichJobs(db: Database, embed: Embed, options: Limits & { llm?: Llm } = {}) {
  const deadline = options.deadline ?? Date.now() + 8 * 60_000;
  // Embeddings and matches first: they decide which postings are worth reading.
  const embedded = await embedJobs(db, embed, { signal: options.signal, deadline: Math.min(deadline, Date.now() + 5 * 60_000) });
  const matched = await refreshMatches(db, embed, { signal: options.signal, deadline });
  const extraction = await extractJobs(db, { ...options, deadline });
  logger.info("jobs_enriched", { embedded, matched, read: extraction.read, failed: extraction.failed, stopped: extraction.stopped });
  return { embedded, matched, extraction };
}
