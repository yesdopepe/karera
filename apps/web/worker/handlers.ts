import { db } from "../server/db/client";
import type { QueueName, QueuePayload } from "../server/queue/queues";
import { runResearch } from "../server/research/run";
import { sendOutreach, syncOutreach } from "./outreach";

export type Handlers = { [N in QueueName]?: (payload: QueuePayload<N>, signal: AbortSignal) => Promise<void> };

/** Features register their background work here. */
export const handlers: Handlers = {
  "research.company": ({ researchId }, signal) => runResearch(db, researchId, { signal }),
  "outreach.send": sendOutreach,
  "outreach.sync": syncOutreach,
};
