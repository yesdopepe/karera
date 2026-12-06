// Deliberately tied to the protected staging branch and its known test DB.
// This helper has no route, accepts no network input, and never prints secrets.
import { readFile } from "node:fs/promises";

const enabled = process.env.KARERA_PREVIEW_TASK_BOOTSTRAP === "1";
if (!enabled) process.exit(0);
let stage = "verify protected Preview context";
let pool;
try {
  const e = process.env;
  if (e.VERCEL !== "1" || e.VERCEL_ENV !== "preview" || e.VERCEL_GIT_COMMIT_REF !== "feat/real-auth-preview" ||
      e.VERCEL_PROJECT_PRODUCTION_URL === e.VERCEL_URL) throw new Error("wrong deploy");
  const ref = e.KARERA_PREVIEW_TEST_DB_PROJECT;
  if (!/^[a-z]{20}$/.test(ref ?? "")) throw new Error("missing expected staging ref");
  const { parseDatabaseConnection } = await import("../server/db/connection.ts");
  const c = parseDatabaseConnection(e.DATABASE_URL, e.DATABASE_SSL_CA_BASE64);
  const verified = c.ssl && c.database === "postgres" &&
    ((c.host.endsWith(".pooler.supabase.com") && c.user === "postgres." + ref) ||
      (c.host === "db." + ref + ".supabase.co" && c.user === "postgres"));
  if (!verified) throw new Error("wrong test database");
  const { Pool } = await import("pg");
  const { PostgresSaver } = await import("@langchain/langgraph-checkpoint-postgres");
  pool = new Pool({ ...c, max: 1, connectionTimeoutMillis: 7_000, statement_timeout: 20_000 });
  stage = "verify database and auth schema";
  const pre = (await pool.query(`select current_database() as name,
    to_regclass('public."user"') is not null as auth,
    to_regclass('public.candidate_profiles') is not null as profiles`)).rows[0];
  if (pre?.name !== "postgres" || !pre.auth || !pre.profiles) throw new Error("schema mismatch");
  stage = "create private ownership table";
  const sql = await readFile(new URL("./sql/application-run-ownership.sql", import.meta.url), "utf8");
  await pool.query(sql);
  stage = "create private LangGraph checkpoints";
  await new PostgresSaver(pool, undefined, { schema: "karera_agent" }).setup();
  stage = "verify table, index and access";
  const post = (await pool.query(`select
    to_regclass('karera_agent.application_run_owners') is not null and
    to_regclass('karera_agent.application_run_owners_single_owner_idx') is not null and
    to_regclass('karera_agent.checkpoints') is not null and
    to_regclass('karera_agent.checkpoint_blobs') is not null and
    to_regclass('karera_agent.checkpoint_writes') is not null as ready,
    not exists (select 1 from pg_roles where rolname in ('anon','authenticated')
      and has_schema_privilege(oid,'karera_agent','USAGE')) as private`)).rows[0];
  if (!post?.ready || !post.private) throw new Error("private checkpoint validation failed");
  console.log("KARERA_PREVIEW_TASK_SCHEMA_READY: ownership, checkpoint tables, and browser-role isolation verified");
} catch {
  console.error("KARERA_PREVIEW_TASK_SCHEMA_BLOCKED: " + stage);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
