import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { queueSchema } from "../queue/client";
import { ownedTables, tableSql, type OwnedTable, type Reader } from "./ownership";

/** How the usage limiter names one person. See claimUsage. */
export const usageHash = (userId: string) => createHash("sha256").update(userId).digest("hex");

// A worker may add a row to a parent that is being deleted, or lock in another
// order. The transaction then changes nothing and can run again.
const retryable = new Set(["23503", "40001", "40P01"]);
const codeOf = (error: unknown): unknown => error instanceof Error
  ? (error as { code?: unknown }).code ?? (error.cause ? codeOf(error.cause) : undefined) : undefined;

/** Deletes the person and every row that belongs to them, or nothing at all. */
export async function eraseUser(db: Database, userId: string): Promise<{ deleted: boolean }> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(async (tx) => {
        const { rows: [person] } = await tx.execute<{ email: string }>(sql`select email from "user" where id = ${userId} for update`);
        if (!person) return { deleted: false };
        const tables = await ownedTables(tx);
        await deleteQueuedWork(tx, tables, userId);
        await tx.execute(sql`delete from "rateLimit" where right("key", 64) = ${usageHash(userId)}`);
        // Sign-in links and OAuth state name the person inside a text value.
        await tx.execute(sql`delete from "verification" where "identifier" = ${person.email}
          or position(${person.email} in "value") > 0 or position(${userId} in "value") > 0 or position(${userId} in "identifier") > 0`);
        for (const table of tables) await tx.execute(sql`delete from ${tableSql(table)} where ${table.where(userId)}`);
        return { deleted: true };
      });
    } catch (error) {
      if (attempt >= 4 || !retryable.has(String(codeOf(error)))) throw error;
    }
  }
}

/** Queue payloads carry only row ids, so a job belongs to whoever owns one of those rows. */
async function deleteQueuedWork(tx: Reader, tables: OwnedTable[], userId: string) {
  const { rows: [queue] } = await tx.execute<{ present: boolean }>(sql`select to_regclass(${queueSchema + ".job"}) is not null as present`);
  if (!queue?.present) return;
  const { rows: keyed } = await tx.execute<{ schema: string; table: string }>(sql`
    select n.nspname as "schema", c.relname as "table" from pg_attribute a join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace where a.attname = 'id' and a.attnum > 0 and c.relkind in ('r', 'p')`);
  const withId = tables.filter((table) => keyed.some((row) => row.schema === table.schema && row.table === table.table));
  const ids = sql.join(withId.map((table) => sql`select id::text as id from ${tableSql(table)} where ${table.where(userId)}`), sql` union all `);
  await tx.execute(sql`
    with own as materialized (${ids})
    delete from ${sql.identifier(queueSchema)}.job j where exists (
      select 1 from jsonb_each_text(case when jsonb_typeof(j.data) = 'object' then j.data else '{}'::jsonb end) field join own on own.id = field.value)`);
}
