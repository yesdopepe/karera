import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CareerReadTools } from "../agent";
import { hashPayload } from "../../security/payload-hash";
import { createDryRunApprovalBoundary, DryRunApprovalConflict } from "./dry-run-approval";
import { releaseToolQuestionLabel } from "../../leads/greenhouse-questions";
import { agentCheckpointSchema, ApplicationRunNotFound, createApplicationRunService } from "./application-run-service";

const testUrl = process.env.DATABASE_URL ?? "";
const enabled = process.env.KARERA_RUN_CHECKPOINT_TEST === "1";
const postingId = "6543219870";
const source = "https://job-boards.greenhouse.io/gitlab/jobs/" + postingId;
const title = "Data Engineer";
const board = "https://job-boards.greenhouse.io/gitlab";
const canary = "private-checkpoint-canary@example.invalid";
const projectCanary = "private rollback delays";
const verify = (url: string) => {
  const address = new URL(url);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(address.hostname) ||
      !["/karera", "/karera_test"].includes(address.pathname)) {
    throw new Error("Checkpoint integration requires a disposable loopback database");
  }
};

describe.skipIf(!enabled)("resumable application graph with real PostgreSQL", () => {
  const alice = randomUUID();
  const bob = randomUUID();
  let pool: pg.Pool;
  let initialCheckpointPool: pg.Pool;
  let newCheckpointPool: pg.Pool;
  const available = { company: "GitLab", provider: "Greenhouse" as const, url: source, status: "ok" as const };
  const search = vi.fn<CareerReadTools["searchJobs"]>().mockResolvedValue({
    jobs: [{ ...available, id: "greenhouse:gitlab:" + postingId, title, location: "Remote" }],
    sources: [{ ...available, url: board }], checkedAt: "",
  });
  const inspect = vi.fn<CareerReadTools["inspectApplication"]>().mockResolvedValue({
    status: "ready", title, url: source, questions: [
      { id: "email", label: "Email", suggest: "email", required: true },
      { id: "visa", label: "Do you require work authorization?", suggest: null, required: true },
      { id: "project", label: releaseToolQuestionLabel, suggest: null, required: true,
        draftKind: "release_tool", controls: [{ kind: "long text" }] },
    ],
  });
  const toolsForOwner = vi.fn((ownerId: string): CareerReadTools => ({
    approvedCvFacts: async () => ownerId === alice ? {
      v: 1, approvedAt: "2026-12-06T10:00:00Z", facts: {
        role: "", skills: "", project: "I built a CI/CD release tool in Go to reduce " + projectCanary + ". It cut rollout time by 12 minutes.",
      },
    } : null,
    searchJobs: search, inspectApplication: inspect, approvedContact: async () =>
      ownerId === alice ? { firstName: "", lastName: "", email: canary, phone: "" } : null,
  }));

  beforeAll(async () => {
    verify(testUrl);
    pool = new pg.Pool({ connectionString: testUrl, max: 4 });
    initialCheckpointPool = new pg.Pool({ connectionString: testUrl, max: 2 });
    newCheckpointPool = new pg.Pool({ connectionString: testUrl, max: 2 });
    const ddl = new URL("../../../scripts/sql/application-run-ownership.sql", import.meta.url);
    await pool.query(await readFile(ddl, "utf8"));
    await new PostgresSaver(initialCheckpointPool, undefined, { schema: agentCheckpointSchema }).setup();
    for (const id of [alice, bob]) {
      await pool.query('insert into "user" (id, name, email) values ($1, $2, $3)', [id, "Synthetic", id + "@example.invalid"]);
    }
  }, 15000);

  afterAll(async () => {
    await Promise.all([pool?.end(), newCheckpointPool?.end()]);
  });

  it("keeps the preparation goal after a fresh graph and pool, denies a peer, and deduplicates concurrent resumes", async () => {
    const runId = randomUUID();
    const first = createApplicationRunService({ ownerPool: pool, checkpointPool: initialCheckpointPool, toolsForOwner });
    const stopped = await first.start(alice, runId, { role: "data engineer", location: null });
    expect(stopped).toMatchObject({ state: "awaiting_location", goal: { role: "data engineer", location: null }, trace: [] });
    expect(search).not.toHaveBeenCalled();
    await initialCheckpointPool.end();

    const fresh = createApplicationRunService({ ownerPool: pool, checkpointPool: newCheckpointPool, toolsForOwner });
    toolsForOwner.mockClear();
    await expect(fresh.advance(bob, runId, "Remote")).rejects.toBeInstanceOf(ApplicationRunNotFound);
    expect(toolsForOwner).not.toHaveBeenCalled();
    expect((await fresh.get(alice, runId)).state).toBe("awaiting_location");
    expect(await fresh.latest(bob)).toBeNull();
    expect(await fresh.latest(alice)).toEqual(stopped);
    await expect(fresh.start(alice, randomUUID(), { role: "another role", location: null })).rejects
      .toThrow("An application task already exists");
    expect(await fresh.remove(bob, runId)).toBe(false);

    const [a, b] = await Promise.all([fresh.advance(alice, runId, "Remote"), fresh.advance(alice, runId, "Istanbul")]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ state: "review_ready", review: { id: runId, jobId: postingId, source, preparedCount: 1,
      projectDraftCountAtPreparation: 1, outstandingRequired: ["Do you require work authorization?", releaseToolQuestionLabel] },
      trace: [
        { tool: "job_search", status: "match", sources: [{ ...available, url: board }] },
        { tool: "application_questions", status: "review_ready", source },
      ],
    });
    expect(a.goal).toEqual({ role: "data engineer", location: search.mock.calls[0]?.[0].location });
    expect(search).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: expect.stringMatching(/^(Remote|Istanbul)$/) });
    expect(inspect).toHaveBeenCalledExactlyOnceWith(postingId);
    expect(JSON.stringify(a)).not.toContain(canary);
    expect(JSON.stringify(a)).not.toContain(projectCanary);
    for (const table of ["checkpoint_blobs", "checkpoint_writes"]) {
      const dump = (await pool.query("select encode(blob, 'escape') as bytes from karera_agent." + table + " where thread_id = $1", [runId])).rows;
      expect(dump.length).toBeGreaterThan(0);
      expect(JSON.stringify(dump)).not.toContain(canary);
      expect(JSON.stringify(dump)).not.toContain(projectCanary);
    }
    expect(await fresh.start(alice, runId, { role: "data engineer", location: null })).toEqual(a);
    await pool.query('delete from "user" where id = $1', [alice]);
    await expect(fresh.get(alice, runId)).rejects.toBeInstanceOf(ApplicationRunNotFound);
    for (const table of ["checkpoints", "checkpoint_blobs", "checkpoint_writes"]) {
      expect((await pool.query("select 1 from karera_agent." + table + " where thread_id = $1", [runId])).rowCount).toBe(0);
    }

  }, 15000);

  it("redacts a failed read and resumes only the unfinished step after a restart", async () => {
    search.mockClear();
    inspect.mockClear();
    inspect.mockRejectedValueOnce(new Error(canary));
    const runId = randomUUID();
    const firstPool = new pg.Pool({ connectionString: testUrl, max: 2 });
    try {
      const start = createApplicationRunService({ ownerPool: pool, checkpointPool: firstPool, toolsForOwner });
      await start.start(bob, runId, { role: "data engineer", location: null });
      await expect(start.advance(bob, runId, "Remote")).rejects.toThrow("Application questions read interrupted");
    } finally {
      await firstPool.end();
    }

    const fresh = createApplicationRunService({ ownerPool: pool, checkpointPool: newCheckpointPool, toolsForOwner });
    const interrupted = await fresh.latest(bob);
    expect(interrupted).toMatchObject({ state: "interrupted", goal: { role: "data engineer", location: "Remote" }, trace: [
      { tool: "job_search", status: "match", sources: [{ ...available, url: board }] },
      { tool: "application_questions", status: "interrupted", source },
    ] });
    expect(JSON.stringify(interrupted)).not.toContain(canary);
    const writes = await pool.query("select encode(blob, 'escape') as bytes from karera_agent.checkpoint_writes where thread_id = $1", [runId]);
    expect(writes.rowCount).toBeGreaterThan(0);
    expect(JSON.stringify(writes.rows)).not.toContain(canary);

    const resumed = await fresh.advance(bob, runId);
    expect(resumed).toMatchObject({ state: "review_ready", review: { id: runId, jobId: postingId, projectDraftCountAtPreparation: 0 },
      trace: [interrupted?.trace[0], { tool: "application_questions", status: "review_ready", source }] });
    expect(search).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "Remote" });
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(await fresh.advance(bob, runId)).toEqual(resumed);
    expect(inspect).toHaveBeenCalledTimes(2);
    await pool.query('delete from "user" where id = $1', [bob]);
  }, 15000);

  it.each(["unavailable", "not_found", "no_questions"] as const)(
    "treats %s correctly without falling back to another posting after restart", async (status) => {
      const owner = randomUUID(), runId = randomUUID();
      const firstPool = new pg.Pool({ connectionString: testUrl, max: 2 });
      const selected = { ...available, id: "greenhouse:gitlab:" + postingId, title, location: "Remote" };
      const anotherId = "6543219871";
      const another = { ...selected, id: "greenhouse:gitlab:" + anotherId,
        title: "Another role", url: "https://job-boards.greenhouse.io/gitlab/jobs/" + anotherId };
      const searchJobs = vi.fn<CareerReadTools["searchJobs"]>().mockResolvedValue({
        jobs: [another, selected], sources: [{ ...available, url: board }], checkedAt: "",
      }).mockResolvedValueOnce({
        jobs: [selected, another], sources: [{ ...available, url: board }], checkedAt: "",
      });
      const inspectApplication = vi.fn<CareerReadTools["inspectApplication"]>().mockResolvedValue({
        status: "ready", title, url: source, questions: [{ id: "email", label: "Email", suggest: "email", required: true }],
      }).mockResolvedValueOnce({ status });
      const approvedContact = vi.fn<CareerReadTools["approvedContact"]>().mockResolvedValue(null);
      const localTools = () => ({ searchJobs, inspectApplication, approvedContact });
      const goal = { role: "data engineer", location: "Remote" };
      try {
        await pool.query('insert into "user" (id, name, email) values ($1, $2, $3)', [owner, "Synthetic", owner + "@example.invalid"]);
        const first = createApplicationRunService({ ownerPool: pool, checkpointPool: firstPool, toolsForOwner: localTools });
        const start = first.start(owner, runId, goal);
        if (status === "unavailable") await expect(start).rejects.toThrow("Application questions read interrupted");
        else await expect(start).resolves.toMatchObject({ state: "blocked", reason: "posting_unavailable" });
        await firstPool.end();

        const fresh = createApplicationRunService({ ownerPool: pool, checkpointPool: newCheckpointPool, toolsForOwner: localTools });
        const before = await fresh.get(owner, runId);
        expect(before).toMatchObject({ goal, trace: [
          { tool: "job_search", status: "match" },
          { tool: "application_questions", status: status === "unavailable" ? "interrupted" : "posting_unavailable", source },
        ] });
        const [resumed, duplicate] = await Promise.all([fresh.advance(owner, runId), fresh.advance(owner, runId)]);
        expect(duplicate).toEqual(resumed);
        if (status === "unavailable") {
          expect(resumed).toMatchObject({ state: "review_ready", goal,
            review: { id: runId, jobId: postingId, source, preparedCount: 0, outstandingRequired: ["Email"] } });
          expect(inspectApplication.mock.calls).toEqual([[postingId], [postingId]]);
          expect(approvedContact).toHaveBeenCalledTimes(1);
        } else {
          expect(resumed).toEqual(before);
          expect(inspectApplication.mock.calls).toEqual([[postingId]]);
          expect(approvedContact).not.toHaveBeenCalled();
        }
        expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: goal.role, location: goal.location });
        expect((await pool.query(`select
          (select count(*)::int from workflows where user_id=$1) as workflows,
          (select count(*)::int from approvals where user_id=$1) as approvals`, [owner])).rows)
          .toEqual([{ workflows: 0, approvals: 0 }]);
      } finally {
        if (!firstPool.ending) await firstPool.end();
        await pool.query('delete from "user" where id = $1', [owner]);
      }
    }, 15000,
  );

  it("resumes an owner-bound dry-run approval on a new Postgres saver and serializes competing decisions", async () => {
    const owner = randomUUID();
    const intent = { action: "outreach" as const, reviewId: randomUUID(), revision: 1,
      payloadHash: hashPayload({ example: "approval fixture, not a draft" }), expiresAt: "2030-01-01T00:05:00.000Z" };
    const firstPool = new pg.Pool({ connectionString: testUrl, max: 2 });
    const options: Omit<Parameters<typeof createDryRunApprovalBoundary>[0], "checkpointer"> = {
      now: () => new Date("2030-01-01T00:00:00.000Z"),
      async withOwnedLock(actor, approvalId, work) {
        const connection = await pool.connect();
        try {
          await connection.query("begin");
          await connection.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [actor + "/" + approvalId]);
          return await work(async () => actor === owner ? intent : null);
        } finally {
          await connection.query("rollback");
          connection.release();
        }
      },
    };
    let approvalId: string;
    try {
      const first = createDryRunApprovalBoundary({ ...options,
        checkpointer: new PostgresSaver(firstPool, undefined, { schema: agentCheckpointSchema }) });
      const pending = await first.start(owner, intent);
      expect(pending.state).toBe("pending");
      approvalId = pending.approvalId;
    } finally {
      await firstPool.end();
    }

    const saver = new PostgresSaver(newCheckpointPool, undefined, { schema: agentCheckpointSchema });
    const fresh = createDryRunApprovalBoundary({ ...options, checkpointer: saver });
    const approve = { decision: "approve" as const, expectedProposalHash: hashPayload(intent), expectedPayloadHash: intent.payloadHash };
    try {
      expect(await fresh.get(owner, approvalId)).toMatchObject({ state: "pending", proposal: intent });
      await expect(fresh.decide(randomUUID(), approvalId, approve)).rejects.toBeInstanceOf(DryRunApprovalConflict);
      const results = await Promise.allSettled([
        fresh.decide(owner, approvalId, approve),
        fresh.decide(owner, approvalId, { ...approve, decision: "reject" }),
      ]);
      expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
      expect(results.filter(({ status }) => status === "rejected")).toEqual([
        { status: "rejected", reason: expect.any(DryRunApprovalConflict) },
      ]);
      expect(await fresh.get(owner, approvalId)).toMatchObject({ state: "resolved", result: {
        kind: "dry-run", proposalHash: approve.expectedProposalHash, actionsExecuted: 0,
      } });
    } finally {
      await saver.deleteThread(hashPayload(["dry-run-approval/v1", owner, approvalId]));
    }
  }, 15000);
});
