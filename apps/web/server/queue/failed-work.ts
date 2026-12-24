import { sql } from "drizzle-orm";

import type { Database } from "../db/client";

/** Counts only, so nothing personal reaches a log or a health check. */
export async function countFailedWork(db: Pick<Database, "execute">) {
  const { rows: [row] } = await db.execute<{ workflows: number; messages: number; applications: number }>(sql`
    select (select count(*)::int from workflows where status = 'failed') as workflows,
      (select count(*)::int from messages where status = 'failed') as messages,
      (select count(*)::int from applications where status = 'failed') as applications`);
  if (!row) throw new Error("Failed work could not be counted");
  return { workflows: row.workflows, messages: row.messages, applications: row.applications };
}
