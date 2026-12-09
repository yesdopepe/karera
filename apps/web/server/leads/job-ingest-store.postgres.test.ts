import { randomInt } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDatabaseConnection } from "../db/connection";
import { captureJobs } from "./job-corpus";
import { persistJobBatch } from "./job-ingest-store";

const enabled = process.env.KARERA_RUN_JOB_INGEST_TEST === "1";
const job = randomInt(1_000_000_000, 2_000_000_000);
const ident = "gitlab:" + job;
const url = "https://job-boards.greenhouse.io/gitlab/jobs/" + job;
const clock = (step: number) => () => new Date(Date.UTC(2026, 0, 1, 0, step));
const captureAt = (title: string, step: number) => captureJobs(async (input) => {
  const isGreenhouse = String(input).startsWith("https://boards-api.greenhouse.io/");
  return new Response(JSON.stringify(isGreenhouse ? { jobs: [
    { id: job, title, absolute_url: url, location: { name: "Remote" } },
  ] } : []), { headers: { "Content-Type": "application/json" } });
}, clock(step));

describe.skipIf(!enabled)("job versions with disposable PostgreSQL", () => {
  let pool: Pool;
  beforeAll(() => {
    const connection = parseDatabaseConnection(process.env.DATABASE_URL, undefined);
    if (!["127.0.0.1", "localhost", "::1"].includes(connection.host)
        || !["karera", "karera_test"].includes(connection.database)) {
      throw new Error("Job ingest integration requires a disposable loopback database");
    }
    pool = new Pool({ ...connection, max: 3, connectionTimeoutMillis: 5_000 });
  });
  afterAll(async () => {
    await pool?.query("delete from jobs where source = $1 and source_job_id = $2", ["greenhouse", ident]);
    await pool?.end();
  });

  it("persists provenance, deduplicates concurrent ingest, keeps changes, and ignores stale observations", async () => {
    const [original, seenLater, amended, reverted] = await Promise.all([
      captureAt("Data Engineer", 0), captureAt("Data Engineer", 1), captureAt("Platform Engineer", 2), captureAt("Data Engineer", 3),
    ]);
    const result = await Promise.all([persistJobBatch(pool, original), persistJobBatch(pool, original)]);
    expect(result.reduce((sum, row) => sum + row.versionsInserted, 0)).toBe(1);
    expect(await persistJobBatch(pool, seenLater)).toEqual({ seen: 1, versionsInserted: 0 });
    expect(await persistJobBatch(pool, amended)).toEqual({ seen: 1, versionsInserted: 1 });
    expect(await persistJobBatch(pool, seenLater)).toEqual({ seen: 0, versionsInserted: 0 });
    expect(await persistJobBatch(pool, reverted)).toEqual({ seen: 1, versionsInserted: 0 });

    const { rows } = await pool.query(`
      select j.canonical_url, j.first_seen_at, j.last_seen_at,
        v.content_hash, v.fetched_at, v.updated_at, v.normalized, v.raw_content
      from jobs j join job_versions v on v.job_id = j.id
      where j.source = $1 and j.source_job_id = $2
      order by v.updated_at desc
    `, ["greenhouse", ident]);
    expect(rows).toHaveLength(2);
    const current = rows[0];
    expect(current.canonical_url).toBe(url);
    expect(current.first_seen_at.toISOString()).toBe(original.jobs[0].fetchedAt);
    expect(current.last_seen_at.toISOString()).toBe(reverted.jobs[0].fetchedAt);
    expect(current.fetched_at.toISOString()).toBe(original.jobs[0].fetchedAt);
    expect(current.updated_at.toISOString()).toBe(reverted.jobs[0].fetchedAt);
    expect(current.content_hash).toBe(original.jobs[0].contentSha256);
    expect(current.normalized).toMatchObject({ title: "Data Engineer",
      sourceEndpoint: "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true" });
    expect(JSON.parse(current.raw_content)).toEqual(current.normalized);
    expect(rows[1].normalized.title).toBe("Platform Engineer");
  });
});
