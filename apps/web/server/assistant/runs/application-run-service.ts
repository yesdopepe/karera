import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { CareerReadTools } from "../agent";
import { applicationGoal, createApplicationGraph, resumeApplication, startApplication,
  type ApplicationGoal, type ReadSource, type ReviewArtifact } from "./application-graph";

export const agentCheckpointSchema = "karera_agent";

type ApplicationTraceEntry =
  | { tool: "job_search"; status: "match" | "no_supported_match" | "sources_unavailable" | "interrupted"; sources: ReadSource[] }
  | { tool: "application_questions"; status: "review_ready" | "posting_unavailable" | "interrupted"; source: string };

export type ApplicationRunView = { goal: ApplicationGoal; trace: readonly ApplicationTraceEntry[] } & (
  | { runId: string; state: "awaiting_location"; question: string }
  | { runId: string; state: "review_ready"; review: ReviewArtifact }
  | { runId: string; state: "blocked"; reason: "sources_unavailable" | "no_supported_match" | "posting_unavailable" }
  | { runId: string; state: "not_started" | "interrupted" });

type Graph = ReturnType<typeof createApplicationGraph>;
type Snapshot = Awaited<ReturnType<Graph["getState"]>>;
const rawConfig = (id: string) => ({ configurable: { thread_id: z.uuid().parse(id) }, durability: "sync" as const });

export class ApplicationRunNotFound extends Error {
  constructor() { super("Application run not found"); }
}

export class ApplicationRunAlreadyPresent extends Error {
  constructor() { super("An application task already exists"); }
}

function waiting(snapshot: Snapshot) {
  return snapshot.tasks.some((task) => task.interrupts.some((i) =>
    Boolean(i.value && typeof i.value === "object" && "type" in i.value && i.value.type === "location")));
}

function view(runId: string, original: ApplicationGoal, snapshot: Snapshot): ApplicationRunView {
  // Snapshot is produced only by our compiled graph and private checkpointer.
  const v = snapshot.values;
  const trace: ApplicationTraceEntry[] = [];
  if (v.searchOutcome) {
    trace.push({ tool: "job_search", status: v.searchOutcome, sources: v.searchSources ?? [] });
  } else if (snapshot.next.includes("search")) {
    trace.push({ tool: "job_search", status: "interrupted", sources: [] });
  }
  if (v.selection && v.prepareOutcome) {
    trace.push({ tool: "application_questions", status: v.prepareOutcome, source: v.selection.source });
  } else if (v.selection && snapshot.next.includes("prepare")) {
    trace.push({ tool: "application_questions", status: "interrupted", source: v.selection.source });
  }
  // The ownership record keeps the original role. Only the user’s location
  // answer can refine it in the graph; an empty location explicitly means any.
  const savedGoal = applicationGoal.safeParse(v.goal);
  const goal = {
    role: original.role,
    location: original.location ?? (savedGoal.success ? savedGoal.data.location : null),
  };
  const context = { runId, goal, trace };
  if (v.review) return { ...context, state: "review_ready", review: v.review };
  if (waiting(snapshot)) return { ...context, state: "awaiting_location", question: "Where should I look for jobs?" };
  for (const reason of [v.searchOutcome, v.prepareOutcome]) {
    if (reason === "sources_unavailable" || reason === "no_supported_match" || reason === "posting_unavailable") {
      return { ...context, state: "blocked", reason };
    }
  }
  return { ...context, state: v.goal ? "interrupted" : "not_started" };
}

export function createApplicationRunService(deps: {
  ownerPool: Pool;
  checkpointPool: Pool;
  toolsForOwner: (ownerId: string) => CareerReadTools;
}) {
  if (deps.ownerPool === deps.checkpointPool) {
    throw new Error("Use an independent checkpoint pool to avoid deadlocks while the owner lock is held");
  }
  const saver = new PostgresSaver(deps.checkpointPool, undefined, { schema: agentCheckpointSchema });

  async function owned<T>(ownerId: string, runId: string, fn: (graph: Graph, goal: ApplicationGoal) => Promise<T>): Promise<T> {
    const id = z.uuid().parse(runId);
    const client: PoolClient = await deps.ownerPool.connect();
    try {
      await client.query("begin");
      // Transaction-scoped lock works with a transaction pooler and serializes
      // concurrent resume calls. The checkpointer writes through a different pool.
      await client.query("set local lock_timeout = '15s'");
      const row = (await client.query(
        "select goal from karera_agent.application_run_owners where run_id = $1 and owner_id = $2 for update",
        [id, ownerId],
      )).rows[0];
      if (!row) throw new ApplicationRunNotFound();
      const graph = createApplicationGraph(deps.toolsForOwner(ownerId), saver);
      const result = await fn(graph, applicationGoal.parse(row.goal));
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async start(ownerId: string, runId: string, requestedGoal: ApplicationGoal) {
      const id = z.uuid().parse(runId);
      const goal = applicationGoal.parse(requestedGoal);
      // Commit the ownership record before creating any LangGraph checkpoint.
      await deps.ownerPool.query(
        "insert into karera_agent.application_run_owners (run_id, owner_id, goal) values ($1, $2, $3::jsonb) on conflict do nothing",
        [id, ownerId, JSON.stringify(goal)],
      );
      const existing = (await deps.ownerPool.query(
        "select run_id from karera_agent.application_run_owners where owner_id = $1", [ownerId],
      )).rows[0];
      if (existing && existing.run_id !== id) throw new ApplicationRunAlreadyPresent();
      return owned(ownerId, id, async (graph, original) => {
        if (goal.location !== original.location || goal.role !== original.role) throw new Error("Run ID belongs to a different goal");
        let snapshot = await graph.getState(rawConfig(id));
        if (view(id, original, snapshot).state === "not_started") {
          await startApplication(graph, id, original);
          snapshot = await graph.getState(rawConfig(id));
        }
        return view(id, original, snapshot);
      });
    },
    async latest(ownerId: string) {
      const row = (await deps.ownerPool.query(
        "select run_id from karera_agent.application_run_owners where owner_id = $1", [ownerId],
      )).rows[0];
      if (!row) return null;
      try {
        return await owned(ownerId, row.run_id, async (graph, goal) => view(row.run_id, goal, await graph.getState(rawConfig(row.run_id))));
      } catch (err) {
        if (err instanceof ApplicationRunNotFound) return null;
        throw err;
      }
    },
    async remove(ownerId: string, runId: string) {
      // The deletion takes the same row lock as an in-flight graph and the
      // private-schema trigger deletes all checkpoints with it.
      return Boolean((await deps.ownerPool.query(
        "delete from karera_agent.application_run_owners where run_id = $1 and owner_id = $2",
        [z.uuid().parse(runId), ownerId],
      )).rowCount);
    },
    async get(ownerId: string, runId: string) {
      return owned(ownerId, runId, async (graph, goal) => view(runId, goal, await graph.getState(rawConfig(runId))));
    },
    async advance(ownerId: string, runId: string, location?: string) {
      return owned(ownerId, runId, async (graph, original) => {
        const config = rawConfig(runId);
        let snapshot = await graph.getState(config);
        const previous = view(runId, original, snapshot);
        if (previous.state === "not_started") {
          await startApplication(graph, runId, original);
          snapshot = await graph.getState(config);
        }
        if (waiting(snapshot) && location !== undefined) {
          await resumeApplication(graph, runId, location);
        } else if (!waiting(snapshot) && view(runId, original, snapshot).state === "interrupted" && snapshot.next.length) {
          // Crash recovery can re-execute an unfinished *read*. It never
          // repeats a completed checkpoint or creates a second review ID.
          await graph.invoke(null, config);
        }
        return view(runId, original, await graph.getState(config));
      });
    },
  };
}
