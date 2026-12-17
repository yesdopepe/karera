import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

const namespace = "karera:outreach:hunter:v1:";
const secondsPerDay = 86_400;
export const hunterOwnerDailyLimit = 1;
export const hunterProjectDailyLimit = 8;

export const hunterOwnerBudgetKey = (ownerId: string) =>
  namespace + "owner:" + createHash("sha256").update(ownerId).digest("hex");
export const hunterProjectBudgetKey = namespace + "project";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
const declined = new Error("Hunter lookup limit reached.");

async function claim(t: Pick<Transaction, "execute">, key: string, limit: number) {
  // Reuse existing limiter storage with a separate namespace. Only counters
  // and a bucket timestamp are stored; no domain, mail address or receipt.
  const { rows } = await t.execute<{ granted: number }>(sql`
    insert into "rateLimit" ("id", "key", "count", "lastRequest")
    values (${randomUUID()}, ${key}, 1,
      floor(extract(epoch from transaction_timestamp()) / ${secondsPerDay})::bigint * ${secondsPerDay}::bigint * 1000)
    on conflict ("key") do update set
      "count" = case when "rateLimit"."lastRequest" < excluded."lastRequest"
        then 1 else "rateLimit"."count" + 1 end,
      "lastRequest" = excluded."lastRequest"
    where "rateLimit"."lastRequest" < excluded."lastRequest"
      or ("rateLimit"."lastRequest" = excluded."lastRequest" and "rateLimit"."count" < ${limit})
    returning 1 as granted
  `);
  return rows[0]?.granted === 1;
}

export async function claimHunterLookup(db: Pick<Database, "transaction">, ownerId: string): Promise<boolean> {
  if (!ownerId) return false;
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '900ms'`);
      await tx.execute(sql`set local statement_timeout = '1200ms'`);
      // Always acquire the owner counter before the project counter. If
      // either limit is reached, roll back both, including a new owner row.
      if (!await claim(tx, hunterOwnerBudgetKey(ownerId), hunterOwnerDailyLimit) ||
          !await claim(tx, hunterProjectBudgetKey, hunterProjectDailyLimit)) throw declined;
      return true;
    });
  } catch (error) {
    if (error === declined) return false;
    throw error; // Caller sends a sanitized unavailable response.
  }
}
