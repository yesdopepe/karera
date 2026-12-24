import { purgeExpiredData } from "../server/account/purge";
import { prepareApplication } from "../server/applications/prepare";
import { submitApplication } from "../server/applications/submit";
import { db } from "../server/db/client";
import { embedLocally } from "../server/jobs/embedder";
import { enrichJobs } from "../server/jobs/enrich";
import { ingestBoards } from "../server/jobs/ingest";
import { matchProfile } from "../server/jobs/match";
import { createLogger } from "../server/observability/logger";
import { enqueue } from "../server/queue/client";
import type { QueueName, QueuePayload } from "../server/queue/queues";
import { runResearch } from "../server/research/run";
import { sendOutreach, syncOutreach } from "./outreach";

export type Handlers = { [N in QueueName]?: (payload: QueuePayload<N>, signal: AbortSignal) => Promise<void> };

const log = createLogger("karera-worker");

/** Features register their background work here. */
export const handlers: Handlers = {
  "research.company": ({ researchId }, signal) => runResearch(db, researchId, { signal }),
  "outreach.send": sendOutreach,
  "outreach.sync": syncOutreach,
  "jobs.ingest": async (_payload, signal) => {
    const { newVersions } = await ingestBoards(db, { signal });
    if (newVersions) await enqueue("jobs.enrich", {}, { key: "enrich" });
  },
  "jobs.enrich": async (_payload, signal) => { await enrichJobs(db, embedLocally, { signal }); },
  "jobs.match": async ({ profileId }) => { await matchProfile(db, profileId, embedLocally); },
  "application.prepare": ({ applicationId }, signal) => prepareApplication(applicationId, signal, { db }),
  "application.submit": ({ applicationId }, signal) => submitApplication(applicationId, signal, { db }),
  "privacy.purge": async (_payload, signal) => log.info("privacy_purge", await purgeExpiredData(db, signal)),
};
