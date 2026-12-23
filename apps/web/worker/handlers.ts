import type { QueueName, QueuePayload } from "../server/queue/queues";
import { sendOutreach, syncOutreach } from "./outreach";

export type Handlers = { [N in QueueName]?: (payload: QueuePayload<N>, signal: AbortSignal) => Promise<void> };

/** Features register their background work here. */
export const handlers: Handlers = {
  "outreach.send": sendOutreach,
  "outreach.sync": syncOutreach,
};
