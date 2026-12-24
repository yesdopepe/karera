import { randomUUID } from "node:crypto";
import { like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { claimJobRankingReceipt } from "./job-ranking-once";

describe.skipIf(process.env.KARERA_DISPOSABLE_TEST_DB !== "1")("one-use ranking receipts", () => {
  let database: typeof import("../db/client");
  let tables: typeof import("../db/schema");
  const receipts = () => like(tables.rateLimit.key, "karera:assistant:job-ranking-receipt:v1:%");

  beforeAll(async () => { [database, tables] = await Promise.all([import("../db/client"), import("../db/schema")]); });
  beforeEach(async () => { await database.db.delete(tables.rateLimit).where(receipts()); });
  afterAll(async () => { await database?.db.delete(tables.rateLimit).where(receipts()); });

  it("admits exactly one concurrent claim and cannot spend a missing/expired proof", async () => {
    const { db } = database;
    const proof = { approvalId: randomUUID(), expiresAtMs: Date.now() + 60_000 };
    const names = await Promise.all(Array.from({ length: 12 }, () => claimJobRankingReceipt(db, "synthetic-owner", proof)));
    expect(names.filter(Boolean)).toHaveLength(1);
    expect(await claimJobRankingReceipt(db, "synthetic-owner", { ...proof, expiresAtMs: Date.now() - 2500 })).toBe(false);
    expect(await claimJobRankingReceipt(db, "synthetic-owner", { ...proof, approvalId: randomUUID(), expiresAtMs: 1 })).toBe(false);
    expect(await claimJobRankingReceipt(db, "synthetic-peer", proof)).toBe(true);
    const rows = await db.select({ key: tables.rateLimit.key }).from(tables.rateLimit).where(receipts());
    expect(rows).toHaveLength(2);
    expect(rows.every(({ key }) => !key.includes(proof.approvalId) && !key.includes("synthetic"))).toBe(true);
  });
});
