import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimJobRankingReceipt } from "./job-ranking-once";

// Only a fresh local fixture DB; deliberately ignores DATABASE_URL.
const port = Number(process.env.KARERA_RANKING_FIXTURE_PORT);
describe.skipIf(!Number.isInteger(port) || port < 49152 || port > 65535)("one-use ranking receipts", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle>;
  beforeAll(async () => {
    pool = new Pool({ host: "127.0.0.1", port, user: "karera_ranking_fixture", database: "postgres", max: 8 });
    db = drizzle({ client: pool });
    await pool.query(await readFile(new URL("../../drizzle/0001_auth_rate_limit.sql", import.meta.url), "utf8"));
  });
  afterAll(() => pool?.end());

  it("admits exactly one concurrent claim and cannot spend a missing/expired proof", async () => {
    const proof = { approvalId: randomUUID(), expiresAtMs: Date.now() + 60_000 };
    const names = await Promise.all(Array.from({ length: 12 }, () => claimJobRankingReceipt(db, "synthetic-owner", proof)));
    expect(names.filter(Boolean)).toHaveLength(1);
    expect(await claimJobRankingReceipt(db, "synthetic-owner", { ...proof, expiresAtMs: Date.now() - 2500 })).toBe(false);
    expect(await claimJobRankingReceipt(db, "synthetic-owner", { ...proof, approvalId: randomUUID(), expiresAtMs: 1 })).toBe(false);
    expect(await claimJobRankingReceipt(db, "synthetic-peer", proof)).toBe(true);
    const { rows } = await pool.query('SELECT "key" FROM "rateLimit"');
    expect(rows).toHaveLength(2);
    expect(rows.every(({ key }) => !key.includes(proof.approvalId) && !key.includes("synthetic"))).toBe(true);
  });
});
