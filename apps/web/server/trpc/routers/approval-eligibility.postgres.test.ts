import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as schema from "../../db/schema";
import { gmailControlledPurpose } from "../../outreach/approval-purpose";
import { pilotAction } from "../../outreach/pilot";
import { hashPayload } from "../../security/payload-hash";
import type { TRPCContext } from "../context";
import { approvalRouter } from "./approval";

// Resolve Next's aliases to their real modules in this Vitest-only fixture.
vi.mock("@/server/db/schema", () => import("../../db/schema"));
vi.mock("@/server/outreach/pilot", () => import("../../outreach/pilot"));
vi.mock("@/server/security/payload-hash", () => import("../../security/payload-hash"));

const enabled = process.env.KARERA_RUN_CHECKPOINT_TEST === "1";

describe.skipIf(!enabled)("generic approval eligibility in disposable PostgreSQL", () => {
  const owner = randomUUID();
  const peer = randomUUID();
  const applicationName = "karera-approval-eligibility-" + owner.slice(0, 8);
  const syntheticPayload = { title: "Fixture review" };
  let pool: Pool;
  let db: TRPCContext["db"];

  beforeAll(async () => {
    const connection = new URL(process.env.DATABASE_URL ?? "");
    const disposableName = connection.pathname === "/karera_test" ||
      (process.env.CI === "true" && connection.pathname === "/karera");
    if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1" || !disposableName ||
        !["127.0.0.1", "localhost", "[::1]"].includes(connection.hostname)) {
      throw new Error("Approval eligibility requires a migrated disposable loopback database.");
    }
    pool = new Pool({ connectionString: connection.href, application_name: applicationName,
      max: 4, connectionTimeoutMillis: 2_000 });
    db = drizzle({ client: pool, schema });
    for (const id of [owner, peer]) {
      await pool.query('insert into "user" (id, name, email) values ($1, $2, $3)', [id, "Synthetic", id + "@example.invalid"]);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query("delete from audit_events where user_id = any($1::text[])", [[owner, peer]]);
      await pool.query('delete from "user" where id = any($1::text[])', [[owner, peer]]);
    } finally {
      await pool.end();
    }
  });

  function caller(userId = owner) {
    const session = { user: { id: userId } } as NonNullable<TRPCContext["session"]>;
    return approvalRouter.createCaller({ db, session, requestId: "generic-approval-fixture" });
  }

  async function seed(
    status: (typeof schema.workflows.$inferSelect)["status"],
    actionType = "application.review",
    expiresAt: Date | null = null,
  ) {
    const workflowId = randomUUID();
    const approvalId = randomUUID();
    const expectedPayloadHash = hashPayload(syntheticPayload);
    await db.insert(schema.workflows).values({ id: workflowId, userId: owner, type: "application", status });
    await db.insert(schema.approvals).values({
      id: approvalId, workflowId, userId: owner, actionType, status: "pending",
      payload: syntheticPayload, payloadHash: expectedPayloadHash, expiresAt,
    });
    return { workflowId, decision: { approvalId, expectedPayloadHash, decision: "approve" as const } };
  }

  it("lists only current generic decisions and rejects owner decisions on terminal or specialized rows", async () => {
    const active = await Promise.all([
      seed("draft"), seed("running"), seed("waiting_approval", "application.review", new Date(Date.now() + 60_000)),
    ]);
    const blocked = await Promise.all([
      seed("completed"), seed("failed"), seed("cancelled"),
      seed("waiting_approval", pilotAction), seed("waiting_approval", gmailControlledPurpose),
    ]);
    const expired = await seed("waiting_approval", "application.review", new Date(Date.now() - 60_000));

    const got = await caller().pending({ limit: 100 });
    expect(got.map(row => row.id).sort()).toEqual(active.map(row => row.decision.approvalId).sort());
    expect(await caller(peer).pending({ limit: 100 })).toEqual([]);
    await expect(caller(peer).decide(active[0].decision)).rejects.toMatchObject({ code: "NOT_FOUND" });

    for (const fixture of blocked) {
      await expect(caller().decide(fixture.decision)).rejects.toMatchObject({ code: "CONFLICT" });
      expect((await pool.query("select status, decision_payload from approvals where id = $1", [fixture.decision.approvalId])).rows)
        .toEqual([{ status: "pending", decision_payload: null }]);
    }
    expect((await pool.query("select event_type from audit_events where user_id = $1", [owner])).rows).toEqual([]);
    await expect(caller().decide(expired.decision)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await pool.query("select status from approvals where id = $1", [expired.decision.approvalId])).rows)
      .toEqual([{ status: "expired" }]);

    for (const fixture of active) {
      expect(await caller().decide(fixture.decision)).toMatchObject({ status: "approved" });
    }
  });

  it("rechecks the review digest after a concurrent workflow writer releases its lock", async () => {
    const fixture = await seed("waiting_approval");
    const newPayload = { title: "Updated fixture review" };
    const newHash = hashPayload(newPayload);
    const holder = await pool.connect();
    let attempt: Promise<unknown> | undefined;
    try {
      await holder.query("begin");
      await holder.query("select id from workflows where id = $1 for update", [fixture.workflowId]);
      // Catch immediately so a failed request can never be unhandled while we
      // observe the database's lock wait on another pooled connection.
      attempt = caller().decide(fixture.decision).catch((error: unknown) => error);
      let waiting = false;
      for (let index = 0; index < 50 && !waiting; index++) {
        const result = await pool.query<{ waiting: boolean }>(`select exists (
          select from pg_stat_activity where application_name = $1 and wait_event_type = 'Lock'
            and query like '%"workflows"%' and query like '%for update%'
        ) as waiting`, [applicationName]);
        waiting = result.rows[0].waiting;
        if (!waiting) await wait(20);
      }
      expect(waiting).toBe(true);
      await holder.query("update approvals set payload = $2, payload_hash = $3 where id = $1",
        [fixture.decision.approvalId, newPayload, newHash]);
      await holder.query("commit");
    } finally {
      await holder.query("rollback");
      holder.release();
      if (attempt) await attempt;
    }
    expect(await attempt).toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await pool.query("select status from approvals where id = $1", [fixture.decision.approvalId])).rows)
      .toEqual([{ status: "pending" }]);
    expect(await caller().decide({ ...fixture.decision, expectedPayloadHash: newHash })).toMatchObject({ status: "approved" });
    expect((await pool.query("select event_type from audit_events where workflow_id = $1", [fixture.workflowId])).rows)
      .toEqual([{ event_type: "approval.approved" }]);
  });
});
