import { prepareApplication } from "../server/applications/prepare";
import { submitApplication } from "../server/applications/submit";
import { db } from "../server/db/client";
import type { QueueName, QueuePayload } from "../server/queue/queues";

export type Handlers = { [N in QueueName]?: (payload: QueuePayload<N>, signal: AbortSignal) => Promise<void> };

/** Features register their background work here. */
export const handlers: Handlers = {
  "application.prepare": ({ applicationId }, signal) => prepareApplication(applicationId, signal, { db }),
  "application.submit": ({ applicationId }, signal) => submitApplication(applicationId, signal, { db }),
};
