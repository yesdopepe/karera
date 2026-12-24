import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

import { parseDatabaseConnection } from "./connection";

// One number for every process that migrates, so two of them never run at once.
const migrationLock = 7_203_114;

/** Brings a database up to date: tables, then the private checkpoint tables. Safe to repeat. */
export async function migrateDatabase(env: Record<string, string | undefined> = process.env): Promise<void> {
  const direct = env.DATABASE_MIGRATION_URL?.trim();
  const pool = new pg.Pool({
    ...parseDatabaseConnection(direct || env.DATABASE_URL, env.DATABASE_SSL_CA_BASE64, direct ? "DATABASE_MIGRATION_URL" : "DATABASE_URL"),
    max: 2, connectionTimeoutMillis: 10_000, application_name: "karera-migrate",
  });
  const lock = await pool.connect();
  try {
    await lock.query("select pg_advisory_lock($1)", [migrationLock]);
    await migrate(drizzle(lock), { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
    await lock.query(await readFile(new URL("./checkpoints.sql", import.meta.url), "utf8"));
    await new PostgresSaver(pool, undefined, { schema: "karera_agent" }).setup();
  } finally {
    await lock.query("select pg_advisory_unlock($1)", [migrationLock]).catch(() => undefined);
    lock.release();
    await pool.end();
  }
}
