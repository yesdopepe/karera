// Purpose-specific one-use receipt claim, reusing the migrated rateLimit table.
// This table never sees selected values, CV bytes, source quotes or preferences.
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
const prefix = "karera:assistant:job-ranking-receipt:v1:";

export async function claimJobRankingReceipt(db: Pick<Database, "execute">, ownerId: string, receipt: {
  approvalId: string; expiresAtMs: number;
}): Promise<boolean> {
  const key = prefix + createHash("sha256").update(JSON.stringify([ownerId, receipt.approvalId])).digest("hex");
  const { rows } = await db.execute<{ granted: number }>(sql`
    WITH cleanup AS (
      DELETE FROM "rateLimit"
      WHERE "id" IN (
        SELECT "id" FROM "rateLimit" WHERE "key" LIKE ${prefix + "%"}
          AND "lastRequest" < floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint
        ORDER BY "lastRequest" LIMIT 32 FOR UPDATE SKIP LOCKED
      )
    )
    INSERT INTO "rateLimit" ("id", "key", "count", "lastRequest")
    SELECT ${randomUUID()}, ${key}, 1, ${receipt.expiresAtMs}::bigint
    WHERE ${receipt.expiresAtMs}::bigint > floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint
    ON CONFLICT ("key") DO NOTHING RETURNING 1 AS granted
  `);
  return rows[0]?.granted === 1;
}
