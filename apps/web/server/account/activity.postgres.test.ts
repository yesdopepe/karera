import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { seedDraft, seedUser } from "../campaigns/test-fixtures/seed";
import { deviceName } from "./sessions";

describe.skipIf(process.env.KARERA_DISPOSABLE_TEST_DB !== "1")("activity on PostgreSQL", () => {
  let db: typeof import("../db/client")["db"];
  let pool: typeof import("../db/client")["pool"];
  let schema: typeof import("../db/schema");
  let readActivity: typeof import("./activity")["readActivity"];
  const people: string[] = [];

  beforeAll(async () => {
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "4");
    ({ db, pool } = await import("../db/client"));
    schema = await import("../db/schema");
    ({ readActivity } = await import("./activity"));
  });
  afterEach(async () => {
    const { eraseUser } = await import("./erase");
    for (const id of people.splice(0)) await eraseUser(db, id);
  });
  afterAll(async () => {
    await pool.end();
    vi.unstubAllEnvs();
  });

  async function person() {
    const { userId } = await seedUser(db);
    people.push(userId);
    return userId;
  }
  const record = (userId: string, rows: { eventType: string; outcome?: string; metadata?: Record<string, unknown>; createdAt?: Date }[]) =>
    db.insert(schema.auditEvents).values(rows.map((row) => ({ userId, requestId: randomUUID(), outcome: "success", ...row })));

  it("pages through everything once, newest first, even when a new event arrives in between", async () => {
    const userId = await person();
    // Three share one moment, so the time alone cannot order them.
    const at = (index: number) => new Date(Date.UTC(2026, 10, 1, 9, Math.floor(index / 3)));
    await record(userId, Array.from({ length: 11 }, (_, index) => ({ eventType: "account.exported", createdAt: at(index) })));
    const seen: { id: string; at: string }[] = [];
    let before: string | null = null;
    let pages = 0;
    do {
      const page = await readActivity(db, userId, { limit: 4, before });
      seen.push(...page.items);
      before = page.nextCursor;
      pages += 1;
      if (pages === 1) await record(userId, [{ eventType: "account.exported" }]);
    } while (before);
    expect(pages).toBe(3);
    expect(new Set(seen.map(({ id }) => id)).size).toBe(11);
    expect(seen.map(({ at: time }) => time)).toEqual(seen.map(({ at: time }) => time).sort().reverse());
  });

  it("separates what left Karera from what only changed inside", async () => {
    const userId = await person();
    const { campaignId } = await seedDraft(db, userId, [{ email: "reader@example.com" }]);
    const [message] = await db.select().from(schema.messages).where(eq(schema.messages.campaignId, campaignId));
    await record(userId, [
      { eventType: "outreach.message.sent", metadata: { messageId: message!.id, campaignId } },
      { eventType: "account.exported" },
    ]);
    const left = await readActivity(db, userId, { filter: "left" });
    expect(left.items).toHaveLength(1);
    expect(left.items[0]).toMatchObject({ left: "yes", href: `/account/campaigns/${campaignId}` });
    expect((await readActivity(db, userId)).items).toHaveLength(2);
  });

  it("does not read another person's record, even when an event names its id", async () => {
    const [mine, theirs] = [await person(), await person()];
    const { campaignId, contactIds } = await seedDraft(db, theirs, [{ email: "hidden-reader@example.com" }]);
    const [found] = await db.select().from(schema.messages).where(eq(schema.messages.campaignId, campaignId));
    const message = found!;
    await record(mine, [{ eventType: "outreach.message.sent", metadata: { messageId: message.id, campaignId, contactId: contactIds[0] } }]);
    await record(theirs, [{ eventType: "outreach.message.sent", metadata: { messageId: message.id, campaignId } }]);
    const page = await readActivity(db, mine);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.href).toBeNull();
    expect(JSON.stringify(page)).not.toMatch(/hidden-reader/);
    expect(JSON.stringify(page)).not.toContain(message.subject);
    expect(JSON.stringify(await readActivity(db, theirs))).toContain("hidden-reader@example.com");
  });
});

it("names a device the way a person would", () => {
  const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  expect(deviceName(windows)).toBe("Chrome on Windows");
  expect(deviceName(windows + " Edg/143.0.0.0")).toBe("Edge on Windows");
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
  expect(deviceName("Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
  expect(deviceName("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox on Linux");
  for (const unknown of [null, "", "<script>alert(1)</script>"]) expect(deviceName(unknown)).toBe("Unknown device");
});
