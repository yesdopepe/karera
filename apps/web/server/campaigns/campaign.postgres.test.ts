import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeliveryPolicy } from "./eligibility";
import { FakeGoogle } from "./test-fixtures/fake-google";
import { campaignRows, seedDraft, seedGmail, seedUser } from "./test-fixtures/seed";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const secret = "campaign-tests-only-not-a-real-secret-value";
const day = 86_400_000;
const live: DeliveryPolicy = { mode: "live", allowed: new Set() };

describe.skipIf(!enabled)("campaigns on PostgreSQL with a local Google", () => {
  let db: typeof import("../db/client")["db"];
  let pool: typeof import("../db/client")["pool"];
  let schema: typeof import("../db/schema");
  let lifecycle: typeof import("./lifecycle");
  let drafts: typeof import("./drafts");
  let view: typeof import("./view");
  let send: typeof import("./send");
  let sync: typeof import("./sync");
  let connection: typeof import("../mail/connection");
  let google: FakeGoogle;
  let actor: Awaited<ReturnType<typeof seedUser>>;

  beforeAll(async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", secret);
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "8");
    ({ db, pool } = await import("../db/client"));
    schema = await import("../db/schema");
    lifecycle = await import("./lifecycle");
    drafts = await import("./drafts");
    view = await import("./view");
    send = await import("./send");
    sync = await import("./sync");
    connection = await import("../mail/connection");
  }, 60_000);
  beforeEach(async () => {
    google = await new FakeGoogle().start();
    actor = await person();
  });
  afterEach(async () => {
    await google.stop();
    await db.delete(schema.user).where(inArray(schema.user.id, people.splice(0)));
  });
  afterAll(async () => {
    const { queueClient } = await import("../queue/client");
    await queueClient().then((boss) => boss.stop({ graceful: false }), () => undefined);
    await pool.end();
    vi.unstubAllEnvs();
  });

  const people: string[] = [];
  async function person() {
    const added = await seedUser(db);
    people.push(added.userId);
    return added;
  }
  const gmail = () => connection.createGmailProvider(db, google.http);
  const address = (name = "person") => `${name}-${randomUUID().slice(0, 8)}@example.com`;
  const at = (offset: number) => () => new Date(Date.now() + offset);
  const run = (messageId: string, options: { now?: () => Date; policy?: DeliveryPolicy } = {}) =>
    send.sendCampaignMessage({ db, mail: gmail(), policy: () => options.policy ?? live, now: options.now }, messageId);
  async function runSync(now?: () => Date) {
    const queued: string[] = [];
    const report = await sync.syncCampaigns({ db, mail: gmail(), now, enqueueSend: async (id) => { queued.push(id); return id; } });
    return { ...report, ids: queued };
  }
  const read = async (campaignId: string) => view.readCampaign(db, actor, campaignId, await gmail().status(actor.userId), live);
  async function approve(campaignId: string, policy: DeliveryPolicy = live) {
    const { hash } = await read(campaignId);
    await lifecycle.approveCampaign(db, gmail(), actor, { campaignId, expectedHash: hash ?? "0".repeat(64) }, policy);
    return campaignRows(db, campaignId);
  }
  async function started(count = 1, settings: Parameters<typeof seedDraft>[3] = {}) {
    await seedGmail(db, google, actor.userId, secret);
    const people = Array.from({ length: count }, (_, index) => ({ email: address("p" + index) }));
    const draft = await seedDraft(db, actor.userId, people, settings);
    return { ...draft, people, ...await approve(draft.campaignId) };
  }
  const withFollowUp = { followUpEnabled: true, followUpConfig: { steps: [{ delayDays: 3, body: "Hello {name}, did my email reach you?" }], startAt: null } };
  const only = async (campaignId: string, sequence = 0) => (await campaignRows(db, campaignId)).rows.find((row) => row.sequence === sequence)!;
  const suppressed = async (email: string) => (await db.select().from(schema.suppressions).where(and(eq(schema.suppressions.userId, actor.userId), eq(schema.suppressions.email, email))))[0]?.reason;

  describe("approval", () => {
    it("sends exactly the text on screen, once, with a way to opt out", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const email = address();
      const { campaignId } = await seedDraft(db, actor.userId, [{ email }]);
      const shown = await read(campaignId);
      const { rows, campaign } = await approve(campaignId);
      expect(campaign.status).toBe("active");
      expect(await run(rows[0]!.id)).toBe("sent");
      const [mail, ...others] = google.sentTo(email);
      expect(others).toHaveLength(0);
      expect(mail!.text.replaceAll("\r\n", "\n")).toBe(shown.people[0]!.emails[0]!.body);
      expect(mail!.text).toContain("no thanks");
      expect(mail!.headers).toMatchObject({ subject: "Backend role at Example Robotics", "x-karera-message-id": rows[0]!.id });
      expect(mail!.headers["list-unsubscribe"]).toContain("subject=unsubscribe");
      expect((await campaignRows(db, campaignId)).campaign.status).toBe("completed");
      expect(await run(rows[0]!.id)).toBe("nothing_due");
      expect(google.sentTo(email)).toHaveLength(1);
    });

    it("rejects an approval of a version that changed after it was shown", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: address() }]);
      const { hash, people } = await read(campaignId);
      await drafts.updateDraftEmail(db, actor, { campaignId, messageId: people[0]!.messageId, subject: "Another subject", body: "Another text" });
      await expect(lifecycle.approveCampaign(db, gmail(), actor, { campaignId, expectedHash: hash! }, live)).rejects.toThrow(/changed after you opened it/);
      expect((await campaignRows(db, campaignId)).campaign).toMatchObject({ status: "draft", approvalId: null });
    });

    it("counts two approvals of the same version as one", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: address() }], withFollowUp);
      const { hash } = await read(campaignId);
      const decide = () => lifecycle.approveCampaign(db, gmail(), actor, { campaignId, expectedHash: hash! }, live);
      await Promise.all([decide(), decide(), decide()]);
      const { rows, campaign } = await campaignRows(db, campaignId);
      expect(rows).toHaveLength(2);
      expect(await db.select().from(schema.approvals).where(eq(schema.approvals.workflowId, campaign.workflowId!))).toHaveLength(1);
    });

    it.each([
      ["body", (id: string) => db.update(schema.messages).set({ body: "Changed after approval" }).where(eq(schema.messages.id, id))],
      ["recipient", (id: string) => db.update(schema.messages).set({ recipient: "someone-else@example.com" }).where(eq(schema.messages.id, id))],
    ])("stops the campaign when the %s was changed after approval", async (_label, change) => {
      const { campaignId, rows } = await started();
      await change(rows[0]!.id);
      expect(await run(rows[0]!.id)).toBe("stopped");
      expect(google.mail).toHaveLength(0);
      expect((await campaignRows(db, campaignId)).campaign).toMatchObject({ status: "failed", stopReason: "approval_changed" });
    });

    it("stops when the limit, the approval record or its validity no longer match", async () => {
      const limit = await started();
      await db.update(schema.campaigns).set({ dailyLimit: 49 }).where(eq(schema.campaigns.id, limit.campaignId));
      expect(await run(limit.rows[0]!.id)).toBe("stopped");

      const decision = await seedDraft(db, actor.userId, [{ email: address() }]);
      const approved = await approve(decision.campaignId);
      await db.update(schema.approvals).set({ status: "rejected" }).where(eq(schema.approvals.id, approved.campaign.approvalId!));
      expect(await run(approved.rows[0]!.id)).toBe("stopped");

      const expired = await approve((await seedDraft(db, actor.userId, [{ email: address() }])).campaignId);
      await db.update(schema.approvals).set({ expiresAt: new Date(0) }).where(eq(schema.approvals.id, expired.campaign.approvalId!));
      expect(await run(expired.rows[0]!.id)).toBe("stopped");
      expect((await campaignRows(db, expired.campaign.id)).campaign.stopReason).toBe("approval_expired");
      expect(google.mail).toHaveLength(0);
    });

    it("sends a text of the greatest allowed length, and refuses at approval what could never be sent", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const [long, tooLong] = [address("long"), address("too-long")];
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: long }]);
      const { messageId } = (await read(campaignId)).people[0]!;
      await drafts.updateDraftEmail(db, actor, { campaignId, messageId, subject: "Long", body: "a".repeat(12_000) });
      const { rows } = await approve(campaignId);
      expect(await run(rows[0]!.id)).toBe("sent");
      expect(google.sentTo(long)[0]!.text).toHaveLength(rows[0]!.body.replaceAll("\n", "\r\n").length);

      const other = await seedDraft(db, actor.userId, [{ email: tooLong }], { followUpEnabled: true, followUpConfig: { steps: [{ delayDays: 3, body: "{name} ".repeat(1_500) }], startAt: null } });
      await expect(approve(other.campaignId)).rejects.toThrow(/Follow-up 1 to Deniz Example cannot be sent as it is/);
      expect((await campaignRows(db, other.campaignId)).campaign.status).toBe("draft");
    });

    it("marks an address that cannot be written into an email before approval", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: "deniz@exämple.com" }]);
      expect((await read(campaignId)).people[0]!.blocker).toBe("invalid_address");
      await expect(approve(campaignId)).rejects.toThrow(/cannot be emailed/);
      const apostrophe = address("o'brien");
      const { rows } = await approve((await seedDraft(db, actor.userId, [{ email: apostrophe }])).campaignId);
      expect(await run(rows[0]!.id)).toBe("sent");
      expect(google.sentTo(apostrophe)).toHaveLength(1);
    });

    it("keeps campaigns private to their owner", async () => {
      const { campaignId, contactIds, rows } = await started();
      const peer = await person();
      await seedGmail(db, google, peer.userId, secret);
      await expect(view.readCampaign(db, peer, campaignId, { state: "not_connected" }, live)).rejects.toThrow("Campaign not found");
      await expect(lifecycle.cancelCampaign(db, peer, campaignId)).rejects.toThrow("Campaign not found");
      await expect(drafts.deleteDraft(db, peer, campaignId)).rejects.toThrow("Campaign not found");
      await expect(lifecycle.pauseByUser(db, peer, campaignId)).rejects.toThrow("Campaign not found");
      await expect(lifecycle.resumeCampaign(db, gmail(), peer, campaignId)).rejects.toThrow("Campaign not found");
      await expect(lifecycle.blockRecipient(db, peer, { campaignId, contactId: contactIds[0]! })).rejects.toThrow("Campaign not found");
      await expect(lifecycle.resolveUnknown(db, peer, { campaignId, messageId: rows[0]!.id, sent: true })).rejects.toThrow("Campaign not found");
      expect(await view.listCampaigns(db, peer.userId)).toEqual([]);
      const other = await seedDraft(db, peer.userId, [{ email: address() }]);
      const own = await seedDraft(db, actor.userId, [{ email: address() }]);
      await expect(drafts.combineDrafts(db, actor, [own.campaignId, other.campaignId])).rejects.toThrow("Campaign not found");
    });
  });

  describe("who may be emailed", () => {
    it.each(["risky", "unverified"] as const)("refuses a %s address at approval", async (status) => {
      await seedGmail(db, google, actor.userId, secret);
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: address(), status }]);
      expect((await read(campaignId)).people[0]!.blocker).toBe("not_verified");
      await expect(approve(campaignId)).rejects.toThrow(/cannot be emailed/);
    });

    it("rechecks the latest verification before sending", async () => {
      const { rows, contactIds, campaignId } = await started(1, withFollowUp);
      await db.insert(schema.contactVerifications).values({ contactId: contactIds[0]!, provider: "hunter", status: "invalid", checkedAt: new Date(Date.now() + 1000) });
      expect(await run(rows[0]!.id)).toBe("skipped");
      expect((await campaignRows(db, campaignId)).rows.map(({ status, stopReason }) => [status, stopReason]))
        .toEqual([["skipped", "not_verified"], ["cancelled", "earlier_not_sent"]]);
      expect(google.mail).toHaveLength(0);
    });

    it("sends only to listed addresses unless delivery is live", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const listed = address("listed");
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: listed }, { email: address("other") }]);
      const { rows } = await approve(campaignId);
      const policy = { mode: "allowlist" as const, allowed: new Set([listed]) };
      const results = new Map<string, string>();
      for (const row of rows) results.set(row.recipient, await run(row.id, { policy, now: at(2 * 60_000) }));
      expect(results.get(listed)).toBe("sent");
      expect(google.mail.map(({ headers }) => headers.to)).toEqual([listed]);
      expect([...results.values()].sort()).toEqual(["sent", "skipped"]);
    });

    it("never writes a second first email to the same person from another campaign", async () => {
      const first = await started();
      expect(await run(first.rows[0]!.id)).toBe("sent");
      const again = await seedDraft(db, actor.userId, [{ email: first.people[0]!.email }]);
      expect((await read(again.campaignId)).people[0]!.blocker).toBe("already_contacted");
      await expect(approve(again.campaignId)).rejects.toThrow(/cannot be emailed/);
    });

    it("lets only one of two approved campaigns reach the same person", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const email = address();
      const both = await Promise.all([seedDraft(db, actor.userId, [{ email }]), seedDraft(db, actor.userId, [{ email }])]);
      const ids = [];
      for (const { campaignId } of both) ids.push((await approve(campaignId)).rows[0]!.id);
      const results = await Promise.all(ids.map((id) => run(id)));
      expect(results.sort()).toEqual(["sent", "skipped"]);
      expect(google.sentTo(email)).toHaveLength(1);
    });

    it("counts every campaign of the user against the daily limit, even with concurrent workers", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const ids: string[] = [];
      for (let index = 0; index < 2; index += 1) {
        const { campaignId } = await seedDraft(db, actor.userId, Array.from({ length: 3 }, () => ({ email: address() })), { dailyLimit: 3 });
        ids.push(...(await approve(campaignId)).rows.map(({ id }) => id));
      }
      const later = at(10 * 60_000);
      const results = await Promise.all(ids.map((id) => run(id, { now: later })));
      expect(results.filter((result) => result === "sent")).toHaveLength(3);
      expect(results.filter((result) => result === "rescheduled")).toHaveLength(3);
      expect(google.mail).toHaveLength(3);
      const waiting = await db.select().from(schema.messages).where(and(inArray(schema.messages.id, ids), eq(schema.messages.status, "queued")));
      for (const { scheduledAt } of waiting) expect(scheduledAt!.getTime()).toBeGreaterThan(Date.now() + day - 60_000);
      const nextDay = at(day + 20 * 60_000);
      for (const { id } of waiting) expect(await run(id, { now: nextDay })).toBe("sent");
      expect(google.mail).toHaveLength(6);
    });
  });

  describe("one send per email", () => {
    it("survives eight workers with the same job", async () => {
      const { rows, people } = await started();
      const results = await Promise.all(Array.from({ length: 8 }, () => run(rows[0]!.id)));
      expect(results.filter((result) => result === "sent")).toHaveLength(1);
      expect(google.sentTo(people[0]!.email)).toHaveLength(1);
    });

    it.each([
      ["a lost connection after acceptance", { kind: "drop_after_accept" as const }, "connection_lost"],
      ["a server error after acceptance", { kind: "status" as const, status: 503, accept: true }, "unconfirmed_response"],
      ["a server error", { kind: "status" as const, status: 500 }, "unconfirmed_response"],
      ["an unreadable success", { kind: "malformed_success" as const }, "unconfirmed_response"],
      ["an unexplained 403", { kind: "status" as const, status: 403 }, "unconfirmed_response"],
    ])("never sends again after %s", async (_label, fault, code) => {
      const { rows, campaignId } = await started(1, withFollowUp);
      google.sendFaults = [fault];
      expect(await run(rows[0]!.id)).toBe("unknown");
      const accepted = google.mail.length;
      expect(await only(campaignId)).toMatchObject({ status: "outcome_unknown", failureCode: code });
      for (const later of [0, 10 * 60_000, 4 * day]) expect(await run(rows[0]!.id, { now: at(later) })).toBe("nothing_due");
      expect(google.mail).toHaveLength(accepted);
      expect((await runSync(at(4 * day))).ids).not.toContain(rows[0]!.id);
    });

    it("finds an unconfirmed email in the Sent folder and continues from it", async () => {
      const { rows, campaignId } = await started(1, withFollowUp);
      google.sendFaults = [{ kind: "drop_after_accept" }];
      expect(await run(rows[0]!.id)).toBe("unknown");
      expect((await runSync()).confirmed).toBe(1);
      expect(await only(campaignId)).toMatchObject({ status: "sent", providerMessageId: google.mail[0]!.id });
      expect((await only(campaignId, 1)).scheduledAt).not.toBeNull();
    });

    it("lets go of follow-ups when an email stays unconfirmed for a day", async () => {
      const { rows, campaignId } = await started(1, withFollowUp);
      google.sendFaults = [{ kind: "status", status: 502 }];
      await run(rows[0]!.id);
      await runSync(at(day + 60_000));
      expect(await only(campaignId, 1)).toMatchObject({ status: "cancelled", stopReason: "earlier_unconfirmed" });
      expect((await campaignRows(db, campaignId)).campaign.status).toBe("completed");
    });

    it("records what the person found in the Sent folder without sending again", async () => {
      const { rows, campaignId } = await started(1, withFollowUp);
      google.sendFaults = [{ kind: "status", status: 500 }];
      await run(rows[0]!.id);
      await lifecycle.resolveUnknown(db, actor, { campaignId, messageId: rows[0]!.id, sent: false });
      expect(await only(campaignId)).toMatchObject({ status: "failed", claimedAt: null });
      expect(await only(campaignId, 1)).toMatchObject({ status: "cancelled" });
      expect(await run(rows[0]!.id)).toBe("nothing_due");
      await expect(lifecycle.resolveUnknown(db, actor, { campaignId, messageId: rows[0]!.id, sent: true })).rejects.toThrow(/already known/);
    });

    it("marks a claim without a result as unknown after a crash", async () => {
      const { rows, campaignId } = await started();
      await db.update(schema.messages).set({ status: "sending", claimedAt: new Date() }).where(eq(schema.messages.id, rows[0]!.id));
      await runSync();
      expect((await only(campaignId)).status).toBe("sending");
      expect((await runSync(at(6 * 60_000))).interrupted).toBeGreaterThanOrEqual(1);
      expect(await only(campaignId)).toMatchObject({ status: "outcome_unknown", failureCode: "interrupted" });
      expect(google.mail).toHaveLength(0);
    });
  });

  describe("refusals that prove nothing was sent", () => {
    it.each([
      ["429", { kind: "status" as const, status: 429, headers: { "retry-after": "1800" } }, 1800],
      ["403 rate limit", { kind: "status" as const, status: 403, body: { error: { errors: [{ reason: "userRateLimitExceeded" }] } } }, 120],
    ])("tries again later after a %s", async (_label, fault, seconds) => {
      const { rows, campaignId, people } = await started();
      google.sendFaults = [fault];
      const before = Date.now();
      expect(await run(rows[0]!.id)).toBe("rescheduled");
      const row = await only(campaignId);
      expect(row).toMatchObject({ status: "queued", claimedAt: null });
      expect(row.scheduledAt!.getTime()).toBeGreaterThanOrEqual(before + seconds * 1000);
      expect(await run(row.id)).toBe("nothing_due");
      expect(await run(row.id, { now: at((seconds + 5) * 1000) })).toBe("sent");
      expect(google.sentTo(people[0]!.email)).toHaveLength(1);
    });

    it("pauses after repeated refusals instead of trying forever", async () => {
      const { rows, campaignId } = await started();
      google.sendFaults = Array.from({ length: 10 }, () => ({ kind: "status" as const, status: 429 }));
      const results = [];
      for (let attempt = 0; attempt < 7; attempt += 1) results.push(await run(rows[0]!.id, { now: at(attempt * 4 * 3_600_000) }));
      expect(results).toEqual(["rescheduled", "rescheduled", "rescheduled", "rescheduled", "rescheduled", "paused", "held"]);
      expect((await campaignRows(db, campaignId)).campaign).toMatchObject({ status: "paused", stopReason: "gmail_refused" });
      google.sendFaults = [];
      await lifecycle.resumeCampaign(db, gmail(), actor, campaignId);
      expect((await only(campaignId)).attempts).toBe(0);
      expect(await run(rows[0]!.id, { now: at(day + 1000) })).toBe("sent");
    });

    it("tries again when Google cannot be reached at all", async () => {
      const { rows, campaignId } = await started();
      const gone = await new FakeGoogle().start();
      const closed = gone.origin;
      await gone.stop();
      const mail = connection.createGmailProvider(db, (url, init) => fetch(closed + new URL(url).pathname, init));
      expect(await send.sendCampaignMessage({ db, mail, policy: () => live }, rows[0]!.id)).toBe("rescheduled");
      expect(await only(campaignId)).toMatchObject({ status: "queued", claimedAt: null, failureCode: "unreachable" });
    });

    it("refreshes a rejected token once, then sends", async () => {
      const { rows, people } = await started();
      google.expireTokens();
      expect(await run(rows[0]!.id)).toBe("rescheduled");
      expect(await run(rows[0]!.id, { now: at(3 * 60_000) })).toBe("sent");
      expect(google.sentTo(people[0]!.email)).toHaveLength(1);
    });

    it("gives a rejected token its second try even after an earlier rate limit", async () => {
      const { rows, people, campaignId } = await started();
      google.sendFaults = [{ kind: "status", status: 429 }, { kind: "status", status: 401 }];
      expect(await run(rows[0]!.id)).toBe("rescheduled");
      expect(await run(rows[0]!.id, { now: at(day / 24) })).toBe("rescheduled");
      expect(await gmail().status(actor.userId)).toMatchObject({ state: "connected" });
      expect(await run(rows[0]!.id, { now: at(day / 12) })).toBe("sent");
      expect(google.sentTo(people[0]!.email)).toHaveLength(1);

      const twice = await approve((await seedDraft(db, actor.userId, [{ email: address() }])).campaignId);
      google.sendFaults = [{ kind: "status", status: 401 }, { kind: "status", status: 401 }];
      expect(await run(twice.rows[0]!.id)).toBe("rescheduled");
      expect(await run(twice.rows[0]!.id, { now: at(day / 24) })).toBe("paused");
      expect(await gmail().status(actor.userId)).toMatchObject({ state: "reconnect" });
      expect((await campaignRows(db, campaignId)).campaign.status).toBe("completed");
    });

    it("offers a reconnect when Google refuses to let Karera read the conversation", async () => {
      const { rows, campaignId } = await started(1, withFollowUp);
      expect(await run(rows.find(({ sequence }) => sequence === 0)!.id)).toBe("sent");
      google.readStatus = 403;
      google.readReason = "insufficientPermissions";
      expect(await run((await only(campaignId, 1)).id, { now: at(4 * day) })).toBe("paused");
      expect((await campaignRows(db, campaignId)).campaign.stopReason).toBe("gmail_reconnect");
      expect(await gmail().status(actor.userId)).toMatchObject({ state: "reconnect" });
    });

    it("pauses and asks for a new connection when access was removed at Google", async () => {
      const { rows, campaignId } = await started();
      google.revokeAccess((await gmail().status(actor.userId) as { email: string }).email);
      expect(await run(rows[0]!.id)).toBe("rescheduled");
      expect(await run(rows[0]!.id, { now: at(3 * 60_000) })).toBe("paused");
      expect((await campaignRows(db, campaignId)).campaign).toMatchObject({ status: "paused", stopReason: "gmail_reconnect" });
      expect(await gmail().status(actor.userId)).toMatchObject({ state: "reconnect" });
      await expect(lifecycle.resumeCampaign(db, gmail(), actor, campaignId)).rejects.toThrow(/Reconnect Gmail/);
      expect(google.mail).toHaveLength(0);
    });

    it("does not retry a message Google calls invalid", async () => {
      const { rows, campaignId } = await started(1, withFollowUp);
      google.sendFaults = [{ kind: "status", status: 400 }];
      expect(await run(rows[0]!.id)).toBe("failed");
      expect((await campaignRows(db, campaignId)).rows.map(({ status }) => status)).toEqual(["failed", "cancelled"]);
    });
  });

  describe("follow-ups", () => {
    async function firstSent() {
      const campaign = await started(1, withFollowUp);
      expect(await run(campaign.rows.find(({ sequence }) => sequence === 0)!.id)).toBe("sent");
      return { ...campaign, followUp: await only(campaign.campaignId, 1), mail: google.mail[0]! };
    }

    it("waits the chosen days and stays in the same conversation", async () => {
      const { campaignId, followUp, mail } = await firstSent();
      expect((await runSync(at(2 * day))).ids).not.toContain(followUp.id);
      expect((await runSync(at(3 * day + 1000))).ids).toContain(followUp.id);
      expect(await run(followUp.id, { now: at(3 * day + 1000) })).toBe("sent");
      const second = google.mail[1]!;
      expect(second.threadId).toBe(mail.threadId);
      expect(second.headers).toMatchObject({ "in-reply-to": mail.headers["message-id"], references: mail.headers["message-id"], subject: "Re: " + mail.headers.subject });
      expect(second.text).toContain("Hello Deniz Example, did my email reach you?");
      expect((await campaignRows(db, campaignId)).campaign.status).toBe("completed");
    });

    it("stops after a reply that sync finds", async () => {
      const { campaignId, followUp, mail } = await firstSent();
      await runSync();
      google.reply(mail);
      expect(await runSync()).toMatchObject({ replies: 1 });
      expect(await only(campaignId, 1)).toMatchObject({ status: "cancelled", stopReason: "reply" });
      expect((await only(campaignId)).repliedAt).not.toBeNull();
      expect(await run(followUp.id, { now: at(4 * day) })).toBe("nothing_due");
      expect(google.sentTo(mail.headers.to!)).toHaveLength(1);
    });

    it("stops after a reply that arrived since the last sync", async () => {
      const { followUp, mail, campaignId } = await firstSent();
      google.reply(mail);
      expect(await run(followUp.id, { now: at(4 * day) })).toBe("stopped");
      expect((await only(campaignId, 1)).stopReason).toBe("reply");
    });

    it("plans no follow-up when the reply arrives while the first email is still being sent", async () => {
      const { rows, campaignId } = await started(1, withFollowUp);
      google.onSend = async (mail) => {
        google.reply(mail);
        await runSync();
      };
      expect(await run(rows.find(({ sequence }) => sequence === 0)!.id)).toBe("sent");
      const after = await campaignRows(db, campaignId);
      expect(after.rows.map(({ status }) => status)).toEqual(["sent", "cancelled"]);
      expect(after.campaign.status).toBe("completed");
    });

    it.each([["in the same conversation", true], ["in a new conversation", false]])("treats a bounce %s as a dead address", async (_label, sameThread) => {
      const { campaignId, mail } = await firstSent();
      google.bounce(mail, { sameThread });
      expect(await runSync()).toMatchObject({ bounces: 1 });
      expect(await only(campaignId, 1)).toMatchObject({ status: "cancelled", stopReason: "bounce" });
      expect(await suppressed(mail.headers.to!)).toBe("bounce");
    });

    it("keeps waiting on a delay notice", async () => {
      const { campaignId, mail } = await firstSent();
      google.bounce(mail, { delayed: true });
      await runSync();
      expect((await only(campaignId, 1)).status).toBe("queued");
    });

    it("counts one person's answer once, however long the conversation gets", async () => {
      const { campaignId, followUp, mail } = await firstSent();
      expect(await run(followUp.id, { now: at(3 * day + 1000) })).toBe("sent");
      google.reply(mail);
      expect(await runSync()).toMatchObject({ replies: 1 });
      google.reply(mail);
      expect(await runSync()).toMatchObject({ replies: 0 });
      expect((await view.listCampaigns(db, actor.userId)).find(({ id }) => id === campaignId)).toMatchObject({ people: 1, sent: 2, replied: 1 });
    });

    it("does not take older mail from the same person for an answer", async () => {
      const { campaignId, mail } = await firstSent();
      const older = google.receive(mail.account, { from: `Person <${mail.headers.to}>`, subject: "Something else" });
      older.at = Date.now() - day;
      expect(await runSync()).toMatchObject({ replies: 0 });
      expect(await only(campaignId, 1)).toMatchObject({ status: "queued" });
      google.receive(mail.account, { from: `Person <${mail.headers.to}>`, subject: "Your question" });
      expect(await runSync()).toMatchObject({ replies: 1 });
      expect(await only(campaignId, 1)).toMatchObject({ status: "cancelled", stopReason: "reply" });
    });

    it("honours an unsubscribe email and never writes to that address again", async () => {
      const { campaignId, mail } = await firstSent();
      google.receive(mail.account, { from: mail.headers.to!, subject: "unsubscribe" });
      await runSync();
      expect((await only(campaignId, 1)).stopReason).toBe("opted_out");
      expect(await suppressed(mail.headers.to!)).toBe("opt_out");
    });

    it("ignores unrelated mail", async () => {
      const { campaignId, mail } = await firstSent();
      google.receive(mail.account, { from: "newsletter@example.com", subject: "unsubscribe from anything" });
      expect(await runSync()).toMatchObject({ replies: 0, bounces: 0 });
      expect((await only(campaignId, 1)).status).toBe("queued");
    });

    it("reads every conversation again when Gmail history is gone", async () => {
      const { campaignId, mail } = await firstSent();
      await runSync();
      google.reply(mail);
      google.historyExpired = true;
      expect(await runSync()).toMatchObject({ replies: 1 });
      expect((await only(campaignId, 1)).stopReason).toBe("reply");
    });

    it("repeats a sync that failed half way", async () => {
      const { campaignId, mail } = await firstSent();
      await runSync();
      google.reply(mail);
      google.readStatus = 503;
      expect(await runSync()).toMatchObject({ usersFailed: 1, replies: 0 });
      google.readStatus = null;
      expect(await runSync()).toMatchObject({ replies: 1 });
      expect((await only(campaignId, 1)).stopReason).toBe("reply");
    });

    it("reschedules a follow-up when the conversation cannot be read", async () => {
      const { followUp, campaignId } = await firstSent();
      google.readStatus = 503;
      expect(await run(followUp.id, { now: at(4 * day) })).toBe("rescheduled");
      expect(await only(campaignId, 1)).toMatchObject({ status: "queued", claimedAt: null });
      expect(google.mail).toHaveLength(1);
    });
  });

  describe("control", () => {
    it("holds emails while paused and continues one by one", async () => {
      const { rows, campaignId } = await started(3);
      await lifecycle.pauseByUser(db, actor, campaignId);
      for (const { id } of rows) expect(await run(id, { now: at(3_600_000) })).not.toBe("sent");
      expect((await runSync(at(3_600_000))).ids).toEqual([]);
      await db.update(schema.messages).set({ scheduledAt: new Date(Date.now() - 1000) }).where(eq(schema.messages.campaignId, campaignId));
      await lifecycle.resumeCampaign(db, gmail(), actor, campaignId);
      const times = (await campaignRows(db, campaignId)).rows.map(({ scheduledAt }) => scheduledAt!.getTime()).sort();
      expect(times[1]! - times[0]!).toBe(60_000);
      expect(google.mail).toHaveLength(0);
    });

    it("cancels everything that has not left, from either cancel route", async () => {
      const own = await started(2, withFollowUp);
      await lifecycle.cancelCampaign(db, actor, own.campaignId);
      expect((await campaignRows(db, own.campaignId)).rows.every(({ status }) => status === "cancelled")).toBe(true);
      const generic = await approve((await seedDraft(db, actor.userId, [{ email: address() }])).campaignId);
      await db.update(schema.workflows).set({ status: "cancelled" }).where(eq(schema.workflows.id, generic.campaign.workflowId!));
      expect(await run(generic.rows[0]!.id)).toBe("stopped");
      expect((await campaignRows(db, generic.campaign.id)).campaign.status).toBe("cancelled");
      expect(google.mail).toHaveLength(0);
    });

    it("blocks a person in every campaign at once", async () => {
      const { rows, campaignId, contactIds, people } = await started(1, withFollowUp);
      await run(rows.find(({ sequence }) => sequence === 0)!.id);
      await lifecycle.blockRecipient(db, actor, { campaignId, contactId: contactIds[0]! });
      expect(await only(campaignId, 1)).toMatchObject({ status: "cancelled", stopReason: "opted_out" });
      const again = await seedDraft(db, actor.userId, [{ email: people[0]!.email }]);
      expect((await read(again.campaignId)).people[0]!.blocker).toBe("suppressed");
    });

    it("combines drafts, keeps their evidence and refuses duplicates", async () => {
      const email = address();
      const [one, two, same] = [await seedDraft(db, actor.userId, [{ email }]), await seedDraft(db, actor.userId, [{ email: address() }]), await seedDraft(db, actor.userId, [{ email }])];
      await expect(drafts.combineDrafts(db, actor, [one.campaignId, same.campaignId])).rejects.toThrow(/same person/);
      const [research] = await db.insert(schema.companyResearch).values({ userId: actor.userId, companyId: two.companyId, website: "https://robotics.example.com/", status: "ready" }).returning();
      await db.insert(schema.outreachDrafts).values({ researchId: research!.id, contactId: two.contactIds[0]!, language: "en", tone: "warm", length: "short", subject: "Backend role", body: "Hello", campaignId: two.campaignId });
      const writtenIn = async () => (await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.researchId, research!.id)))[0]!.campaignId;
      await drafts.combineDrafts(db, actor, [one.campaignId, two.campaignId]);
      const combined = await read(one.campaignId);
      // The company must not show this email as unsent once the combined campaign has left.
      expect(await writtenIn()).toBe(one.campaignId);
      expect(combined.people).toHaveLength(2);
      expect(combined.people.every(({ evidence }) => evidence.length === 1 && evidence[0]!.quote)).toBe(true);
      await expect(read(two.campaignId)).rejects.toThrow("Campaign not found");
      await drafts.removeRecipient(db, actor, { campaignId: one.campaignId, messageId: combined.people.find(({ contactId }) => contactId === two.contactIds[0])!.messageId });
      expect(await writtenIn()).toBeNull();
    });

    it("drops evidence when its sentence is edited away, and only then", async () => {
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: address() }]);
      const { messageId, draft } = (await read(campaignId)).people[0]!;
      await drafts.updateDraftEmail(db, actor, { campaignId, messageId, subject: "New subject", body: draft!.body + "\n\nPS: thank you." });
      expect((await read(campaignId)).people[0]!.evidence).toHaveLength(1);
      await drafts.updateDraftEmail(db, actor, { campaignId, messageId, subject: "New subject", body: "I would like to talk about your team." });
      expect((await read(campaignId)).people[0]!.evidence).toHaveLength(0);
    });

    it("deletes a draft with its emails, but never something that was approved", async () => {
      const { campaignId } = await seedDraft(db, actor.userId, [{ email: address() }]);
      await expect(lifecycle.cancelCampaign(db, actor, campaignId)).rejects.toThrow(/never approved/);
      await drafts.deleteDraft(db, actor, campaignId);
      expect((await campaignRows(db, campaignId))).toEqual({ campaign: undefined, rows: [] });
      expect(await view.listCampaigns(db, actor.userId)).toEqual([]);
      const approved = await started();
      await expect(drafts.deleteDraft(db, actor, approved.campaignId)).rejects.toThrow(/already approved/);
    });

    it("cannot edit an approved campaign", async () => {
      const { campaignId, rows } = await started();
      await expect(drafts.updateDraftEmail(db, actor, { campaignId, messageId: rows[0]!.id, subject: "x", body: "y" })).rejects.toThrow(/already approved/);
    });
  });

  describe("Gmail connection", () => {
    it("stores tokens encrypted, revokes them at Google and deletes them", async () => {
      const { campaignId } = await started();
      const [row] = await db.select().from(schema.account).where(and(eq(schema.account.userId, actor.userId), eq(schema.account.providerId, "google")));
      expect(row!.refreshToken).not.toContain("1//");
      expect(row!.accessToken).not.toContain("ya29");
      expect(await gmail().disconnect(actor.userId)).toEqual({ revoked: true });
      expect(google.revokedTokens).toHaveLength(1);
      expect(await db.select().from(schema.account).where(eq(schema.account.id, row!.id))).toHaveLength(0);
      expect(await gmail().status(actor.userId)).toEqual({ state: "not_connected" });
      expect((await campaignRows(db, campaignId)).campaign).toMatchObject({ status: "paused", stopReason: "gmail_disconnected" });
    });

    it("says so when Google does not confirm the removal, and still deletes the tokens", async () => {
      await seedGmail(db, google, actor.userId, secret);
      const offline = connection.createGmailProvider(db, () => Promise.reject(new Error("offline")));
      expect(await offline.disconnect(actor.userId)).toEqual({ revoked: false });
      expect(await gmail().status(actor.userId)).toEqual({ state: "not_connected" });
    });

    it("keeps Google sign-in for someone without a password, without tokens", async () => {
      await db.delete(schema.account).where(and(eq(schema.account.userId, actor.userId), eq(schema.account.providerId, "credential")));
      const { rowId } = await seedGmail(db, google, actor.userId, secret);
      await gmail().disconnect(actor.userId);
      expect((await db.select().from(schema.account).where(eq(schema.account.id, rowId)))[0]).toMatchObject({ accessToken: null, refreshToken: null, scope: null });
    });

    it("asks again when a permission was left unticked", async () => {
      const { rowId } = await seedGmail(db, google, actor.userId, secret);
      await db.delete(schema.gmailConnections).where(eq(schema.gmailConnections.userId, actor.userId));
      await db.update(schema.account).set({ scope: "openid,https://www.googleapis.com/auth/gmail.send" }).where(eq(schema.account.id, rowId));
      expect(await gmail().status(actor.userId)).toEqual({ state: "missing_permission" });
    });

    it("says plainly when the server has no Google client", async () => {
      vi.stubEnv("GOOGLE_CLIENT_ID", "");
      try {
        expect(await gmail().status(actor.userId)).toEqual({ state: "not_configured" });
      } finally {
        vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
      }
    });

    it("refuses to continue a campaign from a different Gmail account", async () => {
      const { campaignId, rows } = await started();
      await gmail().disconnect(actor.userId);
      await seedGmail(db, google, actor.userId, secret, "another." + actor.userId.slice(0, 8) + "@example.com");
      await expect(lifecycle.resumeCampaign(db, gmail(), actor, campaignId)).rejects.toThrow(/You approved this campaign for/);
      expect(await run(rows[0]!.id)).toBe("held");
      expect(google.mail).toHaveLength(0);
    });
  });
});
