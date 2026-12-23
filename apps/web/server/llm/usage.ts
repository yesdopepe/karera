import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import type { Database } from "../db/client";

export type UsagePolicy = { purpose: string; limit: number; windowSeconds: number };

/**
 * Claims one use of a metered provider before calling it. Atomic across
 * processes, uses PostgreSQL's clock and stores no account identifier.
 */
export async function claimUsage(db: Pick<Database, "execute">, userId: string, policy: UsagePolicy): Promise<boolean> {
  const key = `karera:usage:${policy.purpose}:v1:` + createHash("sha256").update(userId).digest("hex");
  const { rows } = await db.execute<{ granted: number }>(sql`
    insert into "rateLimit" ("id", "key", "count", "lastRequest")
    values (${randomUUID()}, ${key}, 1,
      floor(extract(epoch from statement_timestamp()) / ${policy.windowSeconds})::bigint * ${policy.windowSeconds}::bigint * 1000)
    on conflict ("key") do update set
      "count" = case when "rateLimit"."lastRequest" < excluded."lastRequest" then 1 else "rateLimit"."count" + 1 end,
      "lastRequest" = excluded."lastRequest"
    where "rateLimit"."lastRequest" < excluded."lastRequest"
      or ("rateLimit"."lastRequest" = excluded."lastRequest" and "rateLimit"."count" < ${policy.limit})
    returning 1 as granted
  `);
  return rows[0]?.granted === 1;
}
