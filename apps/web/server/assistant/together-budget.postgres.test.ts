import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDatabaseConnection } from "../db/connection";
import * as schema from "../db/schema";
import { claimTogetherAttempt, togetherAttemptLimit, togetherBudgetKey } from "./together-budget";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";

describe.skipIf(!enabled)("Together budget on disposable PostgreSQL", () => {
  const accountA = randomUUID();
  const accountB = randomUUID();
  const keyA = togetherBudgetKey(accountA);
  const keyB = togetherBudgetKey(accountB);
  const authRateKey = "192.0.2.154|/sign-in/email";
  let pool: Pool;
  beforeAll(async () => {
    const connection = parseDatabaseConnection(process.env.DATABASE_URL, undefined);
    if (!["127.0.0.1", "::1"].includes(connection.host) || !["karera", "karera_test"].includes(connection.database)) {
      throw new Error("Together budget tests require a disposable loopback database");
    }
    pool = new Pool({ ...connection, max: 6 });
  });
  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query('delete from "rateLimit" where "key" = any($1)', [[keyA, keyB, authRateKey]]);
    } finally {
      await pool.end();
    }
  });

  it("caps concurrent claims, isolates accounts and existing auth records, and resets a past bucket", async () => {
    const db = drizzle({ client: pool, schema });
    await pool.query('insert into "rateLimit" ("id", "key", "count", "lastRequest") values ($1, $2, 8, 123456)', [randomUUID(), authRateKey]);
    expect(keyA).not.toContain(accountA);
    expect(keyA).not.toEqual(keyB);
    // Avoid running the concurrency assertions across the next bucket boundary.
    // All claims are made against the database and use separate pooled connections.
    const { rows: [clock] } = await pool.query("select mod(extract(epoch from statement_timestamp())::bigint, 900) as elapsed");
    if (Number(clock.elapsed) >= 895) await new Promise(resolve => setTimeout(resolve, (901 - Number(clock.elapsed)) * 1000));
    const accepted = await Promise.all(Array.from({ length: togetherAttemptLimit * 2 }, () => claimTogetherAttempt(db, accountA)));
    expect(accepted.filter(Boolean)).toHaveLength(togetherAttemptLimit);
    expect(await claimTogetherAttempt(db, accountA)).toBe(false);
    expect(await claimTogetherAttempt(db, accountB)).toBe(true);
    const { rows: [authRow] } = await pool.query('select "count", "lastRequest" from "rateLimit" where "key" = $1', [authRateKey]);
    expect(authRow).toEqual({ count: 8, lastRequest: "123456" });

    await pool.query('update "rateLimit" set "lastRequest" = "lastRequest" - 900000 where "key" = $1', [keyA]);
    expect(await claimTogetherAttempt(db, accountA)).toBe(true);
    const { rows } = await pool.query('select "key", "count" from "rateLimit" where "key" = any($1)', [[keyA, keyB]]);
    expect(rows).toHaveLength(2);
    expect(rows.every(row => row.count === 1)).toBe(true);
  }, 10_000);
});
