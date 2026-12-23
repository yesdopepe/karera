import type { QueueName, QueuePayload } from "../server/queue/queues";

export type Handlers = { [N in QueueName]?: (payload: QueuePayload<N>, signal: AbortSignal) => Promise<void> };

/** Features register their background work here. */
export const handlers: Handlers = {};
