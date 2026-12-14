/** Manual, network-dependent smoke. No HTML fixtures, external accounts or send APIs. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { parseDatabaseConnection } from "../server/db/connection";
import * as schema from "../server/db/schema";
import type { TRPCContext } from "../server/trpc/context";
import { outreachRouter, type PilotView } from "../server/trpc/routers/outreach";

const command = (view: PilotView) => ({
  workflowId: view.workflowId, approvalId: view.approvalId, expectedPayloadHash: view.payloadHash,
});

async function main() {
  const connection = parseDatabaseConnection(process.env.DATABASE_URL, undefined);
  if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1" || connection.database !== "karera_test" ||
      !["127.0.0.1", "::1"].includes(connection.host)) {
    throw new Error("Requires explicitly disposable loopback karera_test");
  }
  const pool = new Pool({ ...connection, max: 2, connectionTimeoutMillis: 3500 });
  const db = drizzle({ client: pool, schema });
  const id = randomUUID();
  const api = outreachRouter.createCaller({
    db, requestId: randomUUID(), session: { user: { id } } as TRPCContext["session"],
  });
  try {
    await db.insert(schema.user).values({ id, name: "Synthetic", email: id + "@example.invalid" });
    assert.equal((await api.research({ claim: "hiring-claim", tone: "concise" })).state, "unsupported");
    for (const claim of ["documented-api", "documented-theme"] as const) {
      const input = { claim, tone: "concise" } as const;
      const start = Date.now();
      const research = await api.research(input);
      const elapsedMs = Date.now() - start;
      if (research.state !== "available") {
        console.error(JSON.stringify({ claim, state: research.state, elapsedMs, approved: false }));
        process.exitCode = 1;
        continue;
      }
      assert.equal(research.canSend, false);
      assert.equal(Object.hasOwn(research.draft, "recipient"), false);
      if (research.channel) {
        assert.equal(research.channel.email, null);
        assert.equal(research.channel.canSend, false);
      }
      const { snapshotId, url, chunks, hash } = research.evidence;
      const first = await api.createFromResearch({ ...input, snapshotId });
      assert.deepEqual(first.review.draft, { ...research.draft, recipient: "outreach-pilot@example.com" });
      assert.deepEqual(first.review.capture?.chunks, chunks);
      assert.equal(first.receipt, null);
      const edited = await api.edit({ ...command(first), draft: { claim, tone: "warm" } });
      assert.deepEqual(edited.review.capture, first.review.capture);
      await assert.rejects(api.approve(command(first)), { code: "PRECONDITION_FAILED" });
      const approved = await api.approve(command(edited));
      assert.equal(approved.receipt?.kind, "dry-run");
      assert.equal(approved.receipt.emailsSent, 0);
      assert.deepEqual(await api.approve(command(edited)), approved);
      assert.deepEqual(await api.get({ workflowId: first.workflowId }), approved);
      const audit = await pool.query(
        "SELECT id FROM audit_events WHERE workflow_id=$1 AND event_type='outreach.dry_run.recorded'",
        [first.workflowId],
      );
      assert.equal(audit.rowCount, 1);
      console.log(JSON.stringify({ claim, url, elapsedMs, hash, chunks: chunks.length,
        careersLinkConfirmed: Boolean(research.channel), receipt: approved.receipt.kind, emailsSent: 0 }));
    }
  } finally {
    try {
      await pool.query('DELETE FROM "user" WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  }
}

main().catch(() => {
  console.error("Outreach smoke failed. Check disposable loopback karera_test, migrations and review assertions.");
  process.exitCode = 1;
});
