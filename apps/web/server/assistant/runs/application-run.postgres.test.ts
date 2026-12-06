import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CareerReadTools } from "../agent";
import { agentCheckpointSchema, ApplicationRunNotFound, createApplicationRunService } from "./application-run-service";

const testUrl = process.env.DATABASE_URL ?? "";
const enabled = process.env.KARERA_RUN_CHECKPOINT_TEST === "1";
const postingId = "6543219870";
const source = "https://job-boards.greenhouse.io/gitlab/jobs/" + postingId;
const title = "Data Engineer";
const canary = "private-checkpoint-canary@example.invalid";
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
    sources: [available], checkedAt: "",
  });
  const inspect = vi.fn<CareerReadTools["inspectApplication"]>().mockResolvedValue({
    status: "ready", title, url: source, questions: [
      { id: "email", label: "Email", suggest: "email", required: true },
      { id: "visa", label: "Do you require work authorization?", suggest: null, required: true },
    ],
  });
  const toolsForOwner = vi.fn((ownerId: string): CareerReadTools => ({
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
    expect(stopped.state).toBe("awaiting_location");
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
      outstandingRequired: ["Do you require work authorization?"] } });
    expect(search).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: expect.stringMatching(/^(Remote|Istanbul)$/) });
    expect(inspect).toHaveBeenCalledExactlyOnceWith(postingId);
    expect(JSON.stringify(a)).not.toContain(canary);
    const dump = (await pool.query("select encode(blob, 'escape') as bytes from karera_agent.checkpoint_blobs where thread_id = $1", [runId])).rows;
    expect(dump.length).toBeGreaterThan(0);
    expect(JSON.stringify(dump)).not.toContain(canary);
    expect(await fresh.start(alice, runId, { role: "data engineer", location: null })).toEqual(a);
    await pool.query('delete from "user" where id = $1', [alice]);
    await expect(fresh.get(alice, runId)).rejects.toBeInstanceOf(ApplicationRunNotFound);
    for (const table of ["checkpoints", "checkpoint_blobs", "checkpoint_writes"]) {
      expect((await pool.query("select 1 from karera_agent." + table + " where thread_id = $1", [runId])).rowCount).toBe(0);
    }

  }, 15000);
});
