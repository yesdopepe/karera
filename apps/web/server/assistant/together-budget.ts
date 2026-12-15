import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

export const togetherAttemptLimit = 12;
const windowSeconds = 15 * 60;

// Better Auth's own limiter uses an IP address and route path as its key.
// This application-only namespace cannot overlap that shape. Reuse one row
// per account without storing the raw account identifier in the limiter.
export function togetherBudgetKey(userId: string) {
  return "karera:assistant:together:v1:" + createHash("sha256").update(userId).digest("hex");
}

export async function claimTogetherAttempt(db: Pick<Database, "execute">, userId: string): Promise<boolean> {
  // Use PostgreSQL's clock so warm instances share a bucket, and arbitrate
  // admissions in one statement under the unique key. A delayed statement
  // from an earlier bucket cannot replace a newer bucket.
  const { rows } = await db.execute<{ granted: number }>(sql`
    insert into "rateLimit" ("id", "key", "count", "lastRequest")
    values (${randomUUID()}, ${togetherBudgetKey(userId)}, 1,
      floor(extract(epoch from statement_timestamp()) / ${windowSeconds})::bigint * ${windowSeconds}::bigint * 1000)
    on conflict ("key") do update set
      "count" = case when "rateLimit"."lastRequest" < excluded."lastRequest"
        then 1 else "rateLimit"."count" + 1 end,
      "lastRequest" = excluded."lastRequest"
    where "rateLimit"."lastRequest" < excluded."lastRequest"
      or ("rateLimit"."lastRequest" = excluded."lastRequest" and "rateLimit"."count" < ${togetherAttemptLimit})
    returning 1 as granted
  `);
  return rows[0]?.granted === 1;
}
