import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";

describe.skipIf(!enabled)("durable queue on PostgreSQL", () => {
  let queue: typeof import("./client");
  let database: typeof import("../db/client");
  let worker: ReturnType<typeof import("./client").createBoss>;
  beforeAll(async () => {
    queue = await import("./client");
    database = await import("../db/client");
    worker = queue.createBoss({ worker: true });
    await worker.start();
    await worker.createQueue("outreach.send", { policy: "exclusive", retryLimit: 0 });
  });
  afterAll(async () => {
    await (await queue.queueClient()).stop({ graceful: false });
    await worker.stop({ graceful: false });
    await database.pool.end();
  });

  it("drops the job when the surrounding transaction rolls back", async () => {
    const messageId = randomUUID();
    await expect(database.db.transaction(async (tx) => {
      expect(await queue.enqueue("outreach.send", { messageId }, { key: messageId, tx })).toBeTruthy();
      throw new Error("roll back");
    })).rejects.toThrow("roll back");
    expect(await worker.findJobs("outreach.send", { key: messageId })).toHaveLength(0);
  });

  it("commits with the transaction, keeps the start time and collapses duplicates", async () => {
    const messageId = randomUUID();
    const startAfter = new Date(Date.now() + 86_400_000);
    await database.db.transaction((tx) => queue.enqueue("outreach.send", { messageId }, { key: messageId, startAfter, tx }));
    expect(await queue.enqueue("outreach.send", { messageId }, { key: messageId })).toBeNull();
    const jobs = await worker.findJobs("outreach.send", { key: messageId });
    expect(jobs).toHaveLength(1);
    expect(new Date(jobs[0]!.startAfter).getTime()).toBe(startAfter.getTime());
    await worker.deleteJob("outreach.send", jobs[0]!.id);
  });

  it("rejects payloads that carry more than an id", async () => {
    await expect(queue.enqueue("outreach.send", { messageId: randomUUID(), body: "x" } as never, { key: "x" })).rejects.toThrow();
  });
});
