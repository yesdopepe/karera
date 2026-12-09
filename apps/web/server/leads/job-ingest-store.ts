import type { Pool } from "pg";
import type { JobBatch } from "./job-corpus";

/** Operator-only ingest, never mounted on candidate search or a public API.
 * Only current observations can change the canonical URL or version order.
 * A re-observed former fingerprint becomes current without losing first-seen history. */
export async function persistJobBatch(pool: Pool, batch: JobBatch) {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("set local lock_timeout = '5s'");
    await db.query("set local statement_timeout = '10s'");
    let seen = 0;
    let versionsInserted = 0;
    // Stable lock ordering also prevents deadlocks with an overlapping operator run.
    for (const item of batch.jobs.slice().sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
      const result = await db.query<{ id: string }>(`
        insert into jobs (source, source_job_id, canonical_url, first_seen_at, last_seen_at, created_at, updated_at)
        values ($1, $2, $3, $4, $4, $4, $4)
        on conflict (source, source_job_id) do update
          set last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at,
              canonical_url = excluded.canonical_url, is_active = true
          where jobs.last_seen_at < excluded.last_seen_at
        returning id
      `, [item.provider.toLowerCase(), item.board + ":" + item.externalId, item.url, item.fetchedAt]);
      if (!result.rowCount) continue;
      seen++;
      const jobId = result.rows[0].id;
      const normalized = { ...item.content, sourceEndpoint: item.sourceEndpoint };
      // The bounded provider projection is kept, not raw HTML, URL trackers
      // or arbitrary response properties. It remains untrusted employer text.
      const projection = JSON.stringify(normalized);
      const version = await db.query(`
        insert into job_versions
          (job_id, fetched_at, content_hash, raw_content, normalized, extraction_version, created_at, updated_at)
        values ($1, $2, $3, $4::text, $4::text::jsonb, 'karera-public-job-v1', $2, $2)
        on conflict (job_id, content_hash) do nothing
      `, [jobId, item.fetchedAt, item.contentSha256, projection]);
      if (version.rowCount) versionsInserted++;
      else await db.query(`update job_versions set updated_at = $3
        where job_id = $1 and content_hash = $2 and updated_at < $3`, [jobId, item.contentSha256, item.fetchedAt]);
    }
    await db.query("commit");
    return { seen, versionsInserted };
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}
