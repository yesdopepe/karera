import { mkdtemp, cp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const all = fileURLToPath(new URL("../../drizzle", import.meta.url));
const name = `karera_migrations_${process.pid}`;

/** A migrations folder that stops before the v1 product migration. */
async function earlierMigrations(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "karera-migrations-"));
  await cp(all, folder, { recursive: true });
  const file = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(file, "utf8")) as { entries: { idx: number }[] };
  await writeFile(file, JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.idx < 5) }));
  return folder;
}

describe.skipIf(!enabled)("migrations on PostgreSQL", () => {
  let admin: pg.Client;
  let pool: pg.Pool;
  let earlier: string;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("This test creates a database, so it only runs on this computer");
    admin = new pg.Client({ connectionString: url.href });
    await admin.connect();
    await admin.query(`create database ${name}`);
    url.pathname = `/${name}`;
    pool = new pg.Pool({ connectionString: url.href, max: 1 });
    earlier = await earlierMigrations();
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`drop database if exists ${name}`);
    await admin?.end();
    if (earlier) await rm(earlier, { recursive: true, force: true });
  });

  it("keeps old applications and never shows a practice run as submitted", async () => {
    await migrate(drizzle(pool), { migrationsFolder: earlier });
    await pool.query(`insert into "user" (id, name, email) values ('u1', 'Test', 'old@example.test')`);
    const rows = [["waiting_approval", true], ["dry_run_complete", true], ["submitted", true], ["submitted", false], ["needs_user", true]] as const;
    for (const [index, [status, dryRun]] of rows.entries()) {
      const job = await pool.query<{ id: string }>(
        `insert into jobs (source, source_job_id, canonical_url) values ('greenhouse', $1, $2) returning id`, [`job-${index}`, `https://example.test/${index}`]);
      await pool.query(`insert into applications (user_id, job_id, provider, status, dry_run) values ('u1', $1, 'greenhouse', $2, $3)`, [job.rows[0]!.id, status, dryRun]);
    }
    await migrate(drizzle(pool), { migrationsFolder: all });
    const after = await pool.query<{ status: string }>(`select a.status from applications a join jobs j on j.id = a.job_id order by j.source_job_id`);
    expect(after.rows.map((row) => row.status)).toEqual(["ready_for_preview", "cancelled", "cancelled", "submitted", "needs_user"]);
  }, 60_000);

  it("turns on row-level security for every table", async () => {
    const open = await pool.query<{ relname: string }>(
      `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`,
    );
    expect(open.rows.map((row) => row.relname)).toEqual([]);
  });
});
