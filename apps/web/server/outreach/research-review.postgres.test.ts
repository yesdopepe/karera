import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as schema from "../db/schema";
import { hashPayload } from "../security/payload-hash";
import type { TRPCContext } from "../trpc/context";
import { outreachRouter, type PilotView } from "../trpc/routers/outreach";
import { makePilotReview, pilotAction } from "./pilot";
import { prepareSourceBackedResearch } from "./research-store";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1" || process.env.GITHUB_ACTIONS === "true";
const command = (view: PilotView) => ({
  workflowId: view.workflowId, approvalId: view.approvalId, expectedPayloadHash: view.payloadHash,
});

describe.skipIf(!enabled)("official research to persisted dry-run review", () => {
  it("reuses only an identical active draft for simultaneous and retried preparation", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      !["/karera", "/karera_test"].includes(url.pathname)) throw new Error("Requires disposable loopback PostgreSQL");
    const pool = new Pool({ connectionString: url.href, max: 5, connectionTimeoutMillis: 3500 });
    const retryPool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 3500 });
    const db = drizzle({ client: pool, schema });
    const retryDb = drizzle({ client: retryPool, schema });
    const owner = randomUUID(), peer = randomUUID();
    const api = (id: string, database = db) => outreachRouter.createCaller({
      db: database, requestId: randomUUID(), session: { user: { id } } as TRPCContext["session"],
    });
    const input = { claim: "documented-theme", tone: "warm" } as const;
    const get = vi.fn(async () => new Response(
      "<article><p>Themes are the building block of ikas storefronts.</p><p>This version of the docs is only for early access and beta testers.</p></article>",
      { headers: { "content-type": "text/html" } },
    ));
    try {
      for (const id of [owner, peer]) await db.insert(schema.user).values({ id, name: "Synthetic", email: id + "@example.invalid" });
      const result = await prepareSourceBackedResearch(db, input, get);
      if (result.state !== "available") throw new Error("Missing fixture evidence");
      const request = { ...input, snapshotId: result.evidence.snapshotId };
      const firstBatch = await Promise.all(Array.from({ length: 8 }, () => api(owner).createFromResearch(request)));
      const [first] = firstBatch;
      expect(first.receipt).toBeNull();
      expect(firstBatch).toEqual(Array(8).fill(first));
      // A new connection retries with no previous response or in-memory key.
      expect(await api(owner, retryDb).createFromResearch(request)).toEqual(first);
      const counts = await pool.query(`select
        (select count(*)::int from workflows where user_id=$1) as workflows,
        (select count(*)::int from approvals where user_id=$1) as approvals,
        (select count(*)::int from audit_events where user_id=$1 and event_type='outreach.review.created') as creates,
        (select count(*)::int from audit_events where user_id=$1 and event_type='outreach.dry_run.recorded') as receipts`, [owner]);
      expect(counts.rows).toEqual([{ workflows: 1, approvals: 1, creates: 1, receipts: 0 }]);

      const peerView = await api(peer).createFromResearch(request);
      expect(peerView.workflowId).not.toEqual(first.workflowId);
      expect(peerView.payloadHash).toEqual(first.payloadHash);
      const differentTone = await api(owner).createFromResearch({ ...request, tone: "concise" });
      expect(differentTone.workflowId).not.toEqual(first.workflowId);
      expect(differentTone.payloadHash).not.toEqual(first.payloadHash);

      // A stale digest alone must never return a modified approval.
      await pool.query("update approvals set payload = payload || $2::jsonb where id=$1",
        [first.approvalId, { changed: true }]);
      const afterDrift = await api(owner).createFromResearch(request);
      expect(afterDrift.workflowId).not.toEqual(first.workflowId);
      expect(await api(owner).createFromResearch(request)).toEqual(afterDrift);

      await pool.query("update approvals set expires_at = now() - interval '1 second' where id=$1", [afterDrift.approvalId]);
      const renewed = await api(owner).createFromResearch(request);
      expect(renewed.workflowId).not.toEqual(afterDrift.workflowId);
      expect(await api(owner).createFromResearch(request)).toEqual(renewed);
      const approved = await api(owner).approve(command(renewed));
      expect(approved.receipt?.emailsSent).toBe(0);
      const recreated = await api(owner).createFromResearch(request);
      expect(recreated.workflowId).not.toEqual(renewed.workflowId);
      expect(recreated.receipt).toBeNull();

      await api(owner).edit({ ...command(recreated), draft: { ...input, tone: "concise" } });
      const afterEdit = await api(owner).createFromResearch(request);
      expect(afterEdit.workflowId).not.toEqual(recreated.workflowId);

      await pool.query("update workflows set status='cancelled' where id=$1", [afterEdit.workflowId]);
      const afterCancel = await api(owner).createFromResearch(request);
      expect(afterCancel.workflowId).not.toEqual(afterEdit.workflowId);
      expect(afterCancel.receipt).toBeNull();

      // Preparation never re-fetches sources or dispatches email.
      expect(get).toHaveBeenCalledTimes(2);
    } finally {
      try { await pool.query('delete from "user" where id in ($1,$2)', [owner, peer]); }
      finally { await Promise.all([pool.end(), retryPool.end()]); }
    }
  });

  it("binds public evidence to one owner's reviewed version and recovers the same receipt", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      !["/karera", "/karera_test"].includes(url.pathname)) throw new Error("Requires disposable loopback PostgreSQL");
    const pool = new Pool({ connectionString: url.href, max: 3, connectionTimeoutMillis: 3500 });
    const db = drizzle({ client: pool, schema });
    // Frozen guards from the pre-research Preview: its reader joins on
    // approvalId, its mutations parse this schema, and its generic approval
    // endpoint refuses only the original pilot action.
    const legacyState = z.object({ pilot: z.literal(true), approvalId: z.uuid() });
    async function checkCompatibility(view: PilotView, sample: boolean) {
      const { rows } = await pool.query(
        `select w.state, a.action_type, w.state->>'approvalId' = a.id::text as legacy_join
           from workflows w join approvals a on a.workflow_id=w.id where w.id=$1 and a.id=$2`,
        [view.workflowId, view.approvalId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].action_type).toBe("outreach.pilot-dry-run");
      expect(legacyState.safeParse(rows[0].state).success).toBe(sample);
      expect(rows[0].legacy_join === true).toBe(sample);
    }
    const owner = randomUUID(), peer = randomUUID();
    const caller = (id: string | null) => outreachRouter.createCaller({
      db, requestId: randomUUID(), session: id ? { user: { id } } as TRPCContext["session"] : null,
    });
    const input = { claim: "documented-theme", tone: "concise" } as const;
    const get = vi.fn(async () => new Response(
      "<article><p>Themes are the building block of ikas storefronts.</p><p>This version of the docs is only for early access and beta testers.</p></article>",
      { headers: { "content-type": "text/html" } },
    ));
    try {
      for (const id of [owner, peer]) await db.insert(schema.user).values({ id, name: "Synthetic", email: id + "@example.invalid" });
      const result = await prepareSourceBackedResearch(db, input, get);
      if (result.state !== "available") throw new Error("Missing fixture evidence");
      const api = caller(owner);
      const request = { ...input, snapshotId: result.evidence.snapshotId };
      await expect(caller(null).createFromResearch(request)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      for (const change of [{ claim: "documented-api" }, { claim: "hiring-claim" }, { snapshotId: randomUUID() }] as const) {
        await expect(api.createFromResearch({ ...request, ...change })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      }
      const altered = { ...request, recipient: "other@example.invalid" };
      await expect(api.createFromResearch(altered)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await api.latest()).toBeNull();

      // Seed one existing legacy sample, without reopening the removed test API.
      const oldPayload = makePilotReview({ claim: "documented-api", tone: "concise" });
      if (!oldPayload) throw new Error("Missing legacy fixture");
      const [oldWorkflow] = await db.insert(schema.workflows).values({
        userId: owner, type: "outreach", status: "waiting_approval",
      }).returning();
      const [oldApproval] = await db.insert(schema.approvals).values({
        workflowId: oldWorkflow.id, userId: owner, actionType: pilotAction, status: "pending",
        payload: oldPayload, payloadHash: hashPayload(oldPayload), expiresAt: new Date(Date.now() + 60_000),
      }).returning();
      await db.update(schema.workflows).set({ state: { pilot: true, approvalId: oldApproval.id } })
        .where(eq(schema.workflows.id, oldWorkflow.id));
      const sample = await api.get({ workflowId: oldWorkflow.id });
      await checkCompatibility(sample, true);
      expect(await api.get({ workflowId: sample.workflowId })).toEqual(sample);
      expect((await api.approve(command(sample))).receipt?.emailsSent).toBe(0);

      const first = await api.createFromResearch(request);
      await checkCompatibility(first, false);
      expect(first.receipt).toBeNull();
      expect(first.review.draft).toEqual({ ...result.draft, recipient: "outreach-pilot@example.com" });
      expect(first.review.capture?.chunks).toEqual(result.evidence.chunks);
      await expect(caller(peer).get({ workflowId: first.workflowId })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(caller(peer).approve(command(first))).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(api.edit({ ...command(first), draft: { ...input, claim: "documented-api" } }))
        .rejects.toMatchObject({ code: "BAD_REQUEST" });
      const fresh = await api.edit({ ...command(first), draft: { ...input, tone: "warm" } });
      await checkCompatibility(fresh, false);
      expect(await api.get({ workflowId: first.workflowId })).toEqual(fresh);
      expect(fresh.review.draft.body).not.toBe(first.review.draft.body);
      expect(fresh.review.draft.claims).toEqual(first.review.draft.claims);
      expect(fresh.review.capture).toEqual(first.review.capture);
      await expect(api.approve(command(first))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      const approved = await Promise.all([api.approve(command(fresh)), api.approve(command(fresh))]);
      expect(approved[0].receipt).toMatchObject({ kind: "dry-run", emailsSent: 0 });
      expect(approved[1]).toEqual(approved[0]);
      await checkCompatibility(approved[0], false);
      expect(await caller(owner).latest()).toEqual(approved[0]);
      const audit = await pool.query("select metadata from audit_events where workflow_id=$1 and event_type='outreach.dry_run.recorded'", [first.workflowId]);
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0].metadata).toEqual({ approvalId: fresh.approvalId, receiptId: fresh.approvalId, emailsSent: 0 });

      // The persisted evidence must still match on decision, not only creation.
      const other = await api.createFromResearch(request);
      expect(other.requiresResearch).toBe(false);
      expect(other.review.capture?.extraction).toBe("reviewed-fragments/v2");
      // A valid persisted hash is insufficient under an old/unknown extraction policy.
      const setPolicy = (policy: string) => pool.query(
        "update source_snapshots set metadata=jsonb_set(metadata,'{extraction}',to_jsonb($1::text)) where id=$2",
        [policy, request.snapshotId],
      );
      try {
        for (const policy of ["reviewed-fragments/v1", "unknown"]) {
          await setPolicy(policy);
          expect(await api.get({ workflowId: other.workflowId })).toMatchObject({ requiresResearch: true, receipt: null });
          expect(await api.latest()).toMatchObject({ workflowId: other.workflowId, requiresResearch: true, receipt: null });
          expect(await api.get({ workflowId: fresh.workflowId })).toEqual(approved[0]);
          await expect(api.createFromResearch(request)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
          await expect(api.approve(command(other))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
          await expect(api.edit({ ...command(other), draft: input })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
          expect(await api.approve(command(fresh))).toEqual(approved[0]);
        }
      } finally {
        await setPolicy("reviewed-fragments/v2");
      }
      const snapshotId = request.snapshotId;
      const { rows: [{ metadata }] } = await pool.query("select metadata from source_snapshots where id=$1", [snapshotId]);
      try {
        await pool.query("update source_snapshots set metadata='null'::jsonb where id=$1", [snapshotId]);
        expect(await api.get({ workflowId: other.workflowId })).toMatchObject({ requiresResearch: true, receipt: null });
        await expect(api.approve(command(other))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      } finally {
        await pool.query("update source_snapshots set metadata=$1 where id=$2", [metadata, snapshotId]);
      }
      const chunk = result.evidence.chunks[0];
      try {
        await pool.query("update evidence_chunks set text='not the cited fragment' where id=$1", [chunk.id]);
        await expect(api.approve(command(other))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
        expect(await api.get({ workflowId: other.workflowId })).toMatchObject({ requiresResearch: true, receipt: null });
        expect(await api.approve(command(fresh))).toEqual(approved[0]); // read-only replay
      } finally {
        await pool.query("update evidence_chunks set text=$1 where id=$2", [chunk.text, chunk.id]);
      }
      expect(await api.get({ workflowId: other.workflowId })).toEqual(other);
      // Older pending payloads have no extraction field. Even a matching
      // payload hash and current snapshot cannot make that old draft eligible.
      const legacy = { ...other.review, capture: { ...other.review.capture, extraction: undefined } };
      await pool.query("update approvals set payload=$1, payload_hash=$2 where id=$3",
        [legacy, hashPayload(legacy), other.approvalId]);
      const old = await api.get({ workflowId: other.workflowId });
      expect(old.requiresResearch).toBe(true);
      await expect(api.approve(command(old))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(api.edit({ ...command(old), draft: input })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      // Neither a downgraded nor a mixed pointer can reclassify a captured
      // approval as a sample, even with the correct owner, ID and hash.
      for (const badState of [
        { pilot: true, approvalId: other.approvalId },
        { pilot: "research-v1", approvalId: other.approvalId, researchApprovalId: other.approvalId },
        { pilot: "research-v2", researchApprovalId: other.approvalId },
      ]) {
        await pool.query("update workflows set state=$1 where id=$2", [badState, other.workflowId]);
        await expect(api.get({ workflowId: other.workflowId })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(api.approve(command(other))).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(await api.latest()).toEqual(approved[0]);
      }
      expect(get).toHaveBeenCalledTimes(2); // source reads only
    } finally {
      await pool.query('delete from "user" where id in ($1,$2)', [owner, peer]);
      await pool.end();
    }
  });
});
