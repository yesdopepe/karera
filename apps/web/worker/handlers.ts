import { db } from "../server/db/client";
import { embedLocally } from "../server/jobs/embedder";
import { enrichJobs } from "../server/jobs/enrich";
import { ingestBoards } from "../server/jobs/ingest";
import { matchProfile } from "../server/jobs/match";
import { enqueue } from "../server/queue/client";
import type { QueueName, QueuePayload } from "../server/queue/queues";

export type Handlers = { [N in QueueName]?: (payload: QueuePayload<N>, signal: AbortSignal) => Promise<void> };

/** Features register their background work here. */
export const handlers: Handlers = {
  "jobs.ingest": async (_payload, signal) => {
    const { newVersions } = await ingestBoards(db, { signal });
    if (newVersions) await enqueue("jobs.enrich", {}, { key: "enrich" });
  },
  "jobs.enrich": async (_payload, signal) => { await enrichJobs(db, embedLocally, { signal }); },
  "jobs.match": async ({ profileId }) => { await matchProfile(db, profileId, embedLocally); },
};
