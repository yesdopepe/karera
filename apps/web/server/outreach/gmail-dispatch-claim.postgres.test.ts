import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as schema from "../db/schema";
import {
  createFixtureDispatchClaim, dispatchFixtureKind, fixtureRecipient, fixtureSender, gmailControlledPurpose, type FixtureDispatch,
} from "./gmail-dispatch-claim";
import { createGmailTestClient, gmailTestPayloadHash, GMAIL_SEND_ONLY_SCOPE } from "./gmail-test-client";

const enabled = process.env.KARERA_RUN_GMAIL_DISPATCH_FIXTURE_TEST === "1";

describe.skipIf(!enabled)("durable Gmail dispatch claim with a fake independent provider", () => {
  const owner = randomUUID();
  const other = randomUUID();
  const now = new Date("2026-12-16T00:00:00Z");
  const clock = () => now;
  const payload = {
    from: fixtureSender, to: fixtureRecipient,
    subject: "fixture", text: "secret synthetic content that is not ledger metadata",
  };
  const hash = gmailTestPayloadHash(payload);
  const policy = { mode: "synthetic-only", ownerId: owner, sender: fixtureSender, recipient: fixtureRecipient };
  const options = { policy, clock };
  let observer: Pool;
  const workers: Pool[] = [];
  let connectionString: string;
  const open = () => {
    const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 3_000 });
    workers.push(pool);
    return { pool, db: drizzle({ client: pool, schema }) };
  };

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    // CI provisions a disposable database named karera; require the more
    // specific karera_test name for manual runs. Both opt-ins still apply.
    const disposableName = url.pathname === "/karera_test" || (process.env.CI === "true" && url.pathname === "/karera");
    if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !disposableName) {
      throw new Error("Use a migrated disposable loopback database for the Gmail claim fixture.");
    }
    connectionString = url.href;
    observer = new Pool({ connectionString, max: 2 });
    for (const id of [owner, other]) {
      await observer.query('insert into "user" (id, name, email) values ($1, $2, $3)',
        [id, "Synthetic user", id + "@example.invalid"]);
    }
  });
  afterAll(async () => {
    if (!observer) return;
    try {
      await observer.query("delete from audit_events where user_id = any($1::text[])", [[owner, other]]);
      await observer.query('delete from "user" where id = any($1::text[])', [[owner, other]]);
    } finally {
      for (const pool of workers) if (!pool.ending) await pool.end();
      await observer.end();
    }
  });

  async function seed(options: { workflowStatus?: "waiting_approval" | "cancelled"; expiresAt?: string;
    marker?: string; purpose?: string; decisionPurpose?: string; mailboxes?: { from?: string; to?: string } } = {}) {
    const storedPayload = { ...payload, ...options.mailboxes };
    const storedHash = gmailTestPayloadHash(storedPayload);
    const workflowId = randomUUID();
    const approvalId = randomUUID();
    await observer.query(`insert into workflows (id, user_id, type, status, state)
      values ($1, $2, 'outreach', $3, $4::jsonb)`, [
      workflowId, owner, options.workflowStatus ?? "waiting_approval",
      JSON.stringify({ kind: options.marker ?? dispatchFixtureKind, approvalId }),
    ]);
    await observer.query(`insert into approvals (id, workflow_id, user_id, action_type, status, payload_hash, payload,
      decision_payload, expires_at, decided_at)
      values ($1, $2, $3, $4, 'approved', $5, $6::jsonb, $7::jsonb, $8, $9)`, [
      approvalId, workflowId, owner, options.purpose ?? gmailControlledPurpose, storedHash, JSON.stringify(storedPayload),
      JSON.stringify({ decision: "approve", purpose: options.decisionPurpose ?? gmailControlledPurpose }),
      options.expiresAt ?? "2026-12-16T00:05:00Z", "2026-12-15T23:59:00Z",
    ]);
    return { ownerId: owner, workflowId, approvalId, payloadHash: storedHash };
  }

  const count = async (workflowId: string) => (await observer.query(
    "select count(*)::int as n from audit_events where workflow_id = $1 and event_type = 'fixture.provider.accepted'", [workflowId]
  )).rows[0].n;
  const ledger = async (approvalId: string) => (await observer.query(
    "select decision_payload->'dispatch' as claim from approvals where id = $1", [approvalId]
  )).rows[0].claim;
  const record = async (workflowId: string) => {
    // Separate connection observes the fake provider independently of the
    // dispatch worker's returned receipt, never a Gmail API or recipient.
    await observer.query(`insert into audit_events (user_id, workflow_id, event_type, outcome)
      values ($1, $2, 'fixture.provider.accepted', 'simulation')`, [owner, workflowId]);
  };

  it("blocks peer, stale, mismatched, cancelled, and generic approvals before the provider", async () => {
    const fake = vi.fn<FixtureDispatch>();
    const invoke = createFixtureDispatchClaim(open().db, fake, options);
    const valid = await seed();
    expect(await invoke({ ...valid, ownerId: other })).toMatchObject({ reason: "fixture-owner" });
    expect(await createFixtureDispatchClaim(open().db, fake, { policy: { ...policy, ownerId: other }, clock })(
      { ...valid, ownerId: other },
    )).toMatchObject({ reason: "not-found" });
    expect(await invoke({ ...valid, payloadHash: "a".repeat(64) })).toMatchObject({ reason: "invalid-approval" });
    expect(await invoke(await seed({ expiresAt: now.toISOString() }))).toMatchObject({ reason: "invalid-approval" });
    expect(await invoke(await seed({ workflowStatus: "cancelled" }))).toMatchObject({ reason: "cancelled-before-claim" });
    expect(await invoke(await seed({ marker: "campaign-dry-run/v1" }))).toMatchObject({ reason: "not-found" });
    expect(await invoke(await seed({ purpose: "ordinary-approval" }))).toMatchObject({ reason: "invalid-approval" });
    expect(await invoke(await seed({ decisionPurpose: "ordinary-approval" }))).toMatchObject({ reason: "invalid-approval" });
    await observer.query("update approvals set payload = payload || '{\"subject\":\"changed\"}'::jsonb where id = $1",
      [valid.approvalId]);
    expect(await invoke(valid)).toMatchObject({ reason: "invalid-approval" });
    expect(await ledger(valid.approvalId)).toBeNull();
    expect(fake).not.toHaveBeenCalled();
  });

  it("requires explicit synthetic admission and a fixed mailbox pair before any claim", async () => {
    const ref = await seed();
    const { pool, db } = open();
    const fake = vi.fn<FixtureDispatch>();
    await pool.end(); // An off-policy invocation must not touch a database.
    expect(await createFixtureDispatchClaim(db, fake)(ref))
      .toEqual({ outcome: "blocked", reason: "fixture-disabled" });
    expect(await createFixtureDispatchClaim(db, fake, { clock, policy: { ...policy, recipient: "other@example.invalid" } })(ref))
      .toEqual({ outcome: "blocked", reason: "fixture-disabled" });
    expect(await createFixtureDispatchClaim(db, fake, { clock, policy: { ...policy, mode: "controlled-test" } })(ref))
      .toEqual({ outcome: "blocked", reason: "fixture-disabled" });
    expect(await ledger(ref.approvalId)).toBeNull();

    const invoke = createFixtureDispatchClaim(open().db, fake, options);
    for (const mailboxes of [{ from: "other@example.invalid" }, { to: "other@example.invalid" }, { to: "other@example.com" }]) {
      const mismatched = await seed({ mailboxes });
      expect(await invoke(mismatched)).toEqual({ outcome: "blocked", reason: "fixture-mailbox" });
      expect(await ledger(mismatched.approvalId)).toBeNull();
    }
    expect(fake).not.toHaveBeenCalled();
  });

  it("claims before I/O, blocks a fresh worker while the provider is pending, and replays one receipt", async () => {
    const ref = await seed();
    let started!: () => void;
    let release!: () => void;
    const providerStarted = new Promise<void>((resolve) => { started = resolve; });
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const fake = vi.fn<FixtureDispatch>(async () => {
      const claim = await ledger(ref.approvalId);
      expect(claim).toMatchObject({ payloadHash: hash, receipt: null });
      started();
      await pending;
      await record(ref.workflowId);
      return { outcome: "accepted", providerMessageId: "fixture-id" };
    });
    const first = open();
    const inFlight = createFixtureDispatchClaim(first.db, fake, options)(ref);
    await providerStarted;
    const fresh = open();
    const replay = createFixtureDispatchClaim(fresh.db, fake, options);
    try {
      expect(await replay(ref)).toMatchObject({ reason: "claimed-no-receipt" });
      expect(await count(ref.workflowId)).toBe(0);
      await observer.query("update workflows set status = 'cancelled' where id = $1", [ref.workflowId]);
      expect(await replay(ref)).toMatchObject({ reason: "claimed-no-receipt" });
    } finally { release(); }
    expect(await inFlight).toEqual({ outcome: "accepted", providerMessageId: "fixture-id" });
    await first.pool.end();
    await fresh.pool.end();
    const reopened = open();
    expect(await createFixtureDispatchClaim(reopened.db, fake, options)(ref))
      .toEqual({ outcome: "accepted", providerMessageId: "fixture-id" });
    expect(await count(ref.workflowId)).toBe(1);
    expect(JSON.stringify(await ledger(ref.approvalId))).not.toContain(payload.text);
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it("does not resend after a timeout when the fake provider commits acceptance late", async () => {
    const ref = await seed();
    let release!: () => void;
    let delivered!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const deliveryRecorded = new Promise<void>((resolve) => { delivered = resolve; });
    const fake = vi.fn<FixtureDispatch>(async (attempt) => {
      const client = createGmailTestClient({
        mode: "controlled-test", senderMailbox: payload.from, allowedRecipient: payload.to,
        grantedScopes: [GMAIL_SEND_ONLY_SCOPE], timeoutMs: 15,
      }, async () => {
        await pending;
        await record(ref.workflowId);
        delivered();
        return { status: 200, body: { id: "late-fixture-id" } };
      }, clock);
      return client.dispatchOnce(attempt);
    });
    const first = open();
    expect(await createFixtureDispatchClaim(first.db, fake, options)(ref))
      .toEqual({ outcome: "unknown", reason: "timeout" });
    expect(await count(ref.workflowId)).toBe(0);
    await first.pool.end();
    release();
    await deliveryRecorded;
    const reopened = open();
    expect(await createFixtureDispatchClaim(reopened.db, fake, options)(ref))
      .toEqual({ outcome: "unknown", reason: "timeout" });
    expect(await count(ref.workflowId)).toBe(1);
    expect(fake).toHaveBeenCalledTimes(1);
    expect(await ledger(ref.approvalId)).toMatchObject({ receipt: { outcome: "unknown" } });
  });

  it("does not invent a receipt or retry when the provider accepted but the ledger could not write", async () => {
    const ref = await seed();
    const first = open();
    const fake = vi.fn<FixtureDispatch>(async () => {
      await record(ref.workflowId);
      await first.pool.end(); // Committed claim survives. This worker cannot write its receipt.
      return { outcome: "accepted", providerMessageId: "not-persisted" };
    });
    expect(await createFixtureDispatchClaim(first.db, fake, options)(ref))
      .toEqual({ outcome: "unknown", reason: "receipt-unconfirmed" });
    const reopened = open();
    expect(await createFixtureDispatchClaim(reopened.db, fake, options)(ref))
      .toEqual({ outcome: "unknown", reason: "claimed-no-receipt" });
    expect(await count(ref.workflowId)).toBe(1);
    expect(await ledger(ref.approvalId)).toMatchObject({ receipt: null });
    expect(fake).toHaveBeenCalledTimes(1);
  });
});
