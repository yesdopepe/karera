import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.KARERA_RUN_CAMPAIGN_SIMULATION_TEST === "1";

describe.skipIf(!enabled)("persistent, inert campaign cancellation simulation", () => {
  const owner = randomUUID();
  const peer = randomUUID();
  let database: typeof import("../db/client");
  let store: typeof import("./campaign-store");
  const input = { recipients: ["sample-1", "sample-3"], tone: "concise", followUpDays: [4, 9] };
  const decide = (review: { reviewId: string; payloadHash: string }) => ({
    type: "approve" as const, reviewId: review.reviewId, expectedPayloadHash: review.payloadHash,
  });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
        !["/karera", "/karera_test"].includes(url.pathname)) {
      throw new Error("Campaign simulation requires a migrated disposable loopback database.");
    }
    database = await import("../db/client");
    store = await import("./campaign-store");
    for (const id of [owner, peer]) {
      await database.pool.query('insert into "user" (id, name, email) values ($1, $2, $3)',
        [id, "Synthetic person", id + "@example.invalid"]);
    }
  });
  afterAll(async () => {
    if (database) {
      try {
        await database.pool.query("delete from audit_events where user_id = any($1::text[])", [[owner, peer]]);
        await database.pool.query('delete from "user" where id = any($1::text[])', [[owner, peer]]);
      } finally {
        await database.pool.end();
      }
    }
  });

  it("binds synthetic signals to an approved owner, recipient and exact receipt and persists once", async () => {
    const pending = await store.saveNewCampaign(owner, input, randomUUID());
    const signal = { eventId: randomUUID(), receiptId: pending.reviewId, recipientId: "sample-1", kind: "reply" };
    const apply = (signalInput = signal) => store.recordCampaignSimulationSignal(owner, pending.id, signalInput);
    await expect(apply()).rejects.toMatchObject({ code: "CONFLICT" });
    const approved = await store.updateCampaign(owner, pending.id, decide(pending), randomUUID());
    if (!approved.receipt) throw new Error("Expected an inert receipt.");
    await expect(apply({ ...signal, receiptId: randomUUID() })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(apply({ ...signal, recipientId: "sample-2" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(store.recordCampaignSimulationSignal(peer, pending.id, signal)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const [result, repeated] = await Promise.all([apply(), apply()]);
    expect(result).toEqual(repeated);
    expect(result).toMatchObject({ receiptId: approved.receipt.id, emailsSent: 0, scheduledJobs: 0 });
    expect(result.followUps.map(({ recipientId, daysAfterInitial, status }) => [recipientId, daysAfterInitial, status]))
      .toEqual([["sample-1", 4, "would-cancel"], ["sample-1", 9, "would-cancel"],
        ["sample-3", 4, "hypothetical"], ["sample-3", 9, "hypothetical"]]);
    expect(Date.parse(result.followUps[0].wouldBeDueAt) - Date.parse(approved.receipt.recordedAt)).toBe(4 * 86_400_000);
    await expect(apply({ ...signal, recipientId: "sample-3" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await apply({ ...signal, eventId: randomUUID(), kind: "bounce" })).toEqual(result);

    const another = await apply({ ...signal, eventId: randomUUID(), recipientId: "sample-3", kind: "bounce" });
    expect(another.followUps.every(({ status }) => status === "would-cancel")).toBe(true);
    expect(await store.readCampaign(owner, pending.id)).toEqual(approved);
    const counts = await database.pool.query(`select
      (select count(*)::int from audit_events where workflow_id = $1 and event_type =
        'outreach.campaign.synthetic-follow-ups-cancelled') as audits,
      (select count(*)::int from campaigns where workflow_id = $1) as campaigns`, [pending.id]);
    expect(counts.rows).toEqual([{ audits: 2, campaigns: 0 }]);
  });

  it("keeps follow-ups disabled and does not write an empty cancellation", async () => {
    const initial = await store.saveNewCampaign(owner, { ...input, followUpDays: [] }, randomUUID());
    const { receipt } = await store.updateCampaign(owner, initial.id, decide(initial), randomUUID());
    if (!receipt) throw new Error("Expected an inert receipt.");
    const outcome = await store.recordCampaignSimulationSignal(owner, initial.id, {
      eventId: randomUUID(), receiptId: receipt.id, recipientId: "sample-1", kind: "bounce",
    });
    expect(outcome).toMatchObject({ followUps: [], emailsSent: 0, scheduledJobs: 0 });
    const stored = await database.pool.query("select state ? 'simulationSignals' as recorded from workflows where id = $1", [initial.id]);
    expect(stored.rows).toEqual([{ recorded: false }]);
  });
});
