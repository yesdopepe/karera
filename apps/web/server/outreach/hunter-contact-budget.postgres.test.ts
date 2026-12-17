import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "../db/schema";
import { claimHunterLookup, hunterOwnerBudgetKey, hunterProjectBudgetKey, hunterProjectDailyLimit } from "./hunter-contact-budget";

const connectionString = process.env.KARERA_HUNTER_LOCAL_TEST_DATABASE_URL;

describe.skipIf(!connectionString)("Hunter admissions on disposable PostgreSQL", () => {
  let pool: Pool;
  beforeAll(async () => {
    const target = new URL(connectionString!);
    if (target.protocol !== "postgresql:" || target.hostname !== "127.0.0.1" ||
        target.pathname !== "/karera_hunter_disposable" || !target.port || target.search || target.hash) {
      throw new Error("Expected an isolated local Hunter-test database");
    }
    pool = new Pool({ connectionString, max: 10 });
    await pool.query(`create table "rateLimit" (
      "id" text primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null
    )`);
  });

  afterAll(async () => { await pool?.end(); });

  it("atomically caps a concurrent owner and multiple owners, preserves auth rows, and resets UTC buckets", async () => {
    const db = drizzle({ client: pool, schema });
    const owner = randomUUID();
    const older = randomUUID();
    const unrelated = "192.0.2.154|/sign-in/email";
    const expired = "1";
    await pool.query('insert into "rateLimit" ("id","key","count","lastRequest") values ($1,$2,42,$3)',
      [randomUUID(), unrelated, expired]);
    expect(hunterOwnerBudgetKey(owner)).not.toContain(owner);
    expect(await Promise.all(Array.from({ length: 20 }, () => claimHunterLookup(db, owner))).then(x => x.filter(Boolean))).toHaveLength(1);

    const otherOwners = Array.from({ length: 19 }, () => randomUUID());
    const results = await Promise.all(otherOwners.map((account) => claimHunterLookup(db, account)));
    expect(results.filter(Boolean)).toHaveLength(hunterProjectDailyLimit - 1);
    const rejected = otherOwners.filter((_, i) => !results[i]);
    const { rows: rejectedRows } = await pool.query('select "key" from "rateLimit" where "key" = ANY($1)',
      [rejected.map(hunterOwnerBudgetKey)]);
    expect(rejectedRows).toHaveLength(0);

    const { rows: [authRow] } = await pool.query('select "count","lastRequest" from "rateLimit" where "key" = $1', [unrelated]);
    expect(authRow).toEqual({ count: 42, lastRequest: expired });
    const { rows: [projectRow] } = await pool.query('select "count" from "rateLimit" where "key" = $1', [hunterProjectBudgetKey]);
    expect(projectRow?.count).toBe(hunterProjectDailyLimit);

    await pool.query('update "rateLimit" set "lastRequest" = $1 where "key" = ANY($2)',
      [expired, [hunterProjectBudgetKey, hunterOwnerBudgetKey(owner)]]);
    expect(await claimHunterLookup(db, owner)).toBe(true);
    expect(await claimHunterLookup(db, older)).toBe(true);
    expect(await claimHunterLookup(db, owner)).toBe(false);
  });
});
