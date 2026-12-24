import "dotenv/config";
import { createServer } from "node:http";

import { db } from "../server/db/client";
import { createLogger } from "../server/observability/logger";
import { createBoss } from "../server/queue/client";
import { countFailedWork } from "../server/queue/failed-work";
import { queues, schedules, type QueueName } from "../server/queue/queues";
import { handlers } from "./handlers";
import { queueOverdueWork } from "./overdue";

const log = createLogger("karera-worker");
const boss = createBoss({ worker: true });
let ready = false;
let failedWork: Awaited<ReturnType<typeof countFailedWork>> | null = null;

/** Logged when it changes. The number alone says whether someone should look. */
async function watchFailedWork() {
  try {
    const next = await countFailedWork(db);
    if (JSON.stringify(next) !== JSON.stringify(failedWork)) log.info("failed_work_totals", { counts: next });
    failedWork = next;
  } catch (error) {
    failedWork = null;
    log.error("failed_work_unavailable", { error });
  }
}

async function start() {
  await boss.start();
  for (const name of Object.keys(queues) as QueueName[]) {
    const { payload, options } = queues[name];
    // "exclusive" with a key keeps at most one queued or active job per key.
    await boss.createQueue(name, { policy: "exclusive", ...options });
    const handle = handlers[name] as ((data: unknown, signal: AbortSignal) => Promise<void>) | undefined;
    if (!handle) continue;
    await boss.work(name, { batchSize: 1, pollingIntervalSeconds: 2 }, async ([job]) => {
      if (!job) return;
      const began = Date.now();
      try {
        await handle(payload.parse(job.data ?? {}), job.signal);
        log.info("job_done", { queue: name, jobId: job.id, ms: Date.now() - began });
      } catch (error) {
        log.error("job_failed", { queue: name, jobId: job.id, ms: Date.now() - began, error });
        throw error;
      }
    });
  }
  await queueOverdueWork();
  for (const { queue, cron } of schedules) {
    if (handlers[queue]) await boss.schedule(queue, cron, {});
    else await boss.unschedule(queue);
  }
  await watchFailedWork();
  watch = setInterval(() => void watchFailedWork(), 60_000);
  ready = true;
  log.info("worker_ready", { queues: Object.keys(handlers) });
}

const health = createServer((request, response) => {
  // Without counts the database did not answer, so the worker cannot do anything useful either.
  const ok = request.url === "/health" || (request.url === "/ready" && ready && failedWork !== null);
  response.writeHead(ok ? 200 : 503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify({ status: ok ? "ok" : "unavailable", ...(request.url === "/ready" && failedWork ? { failed: failedWork } : {}) }));
});
health.listen(Number(process.env.KARERA_WORKER_PORT || 3101), "127.0.0.1");

let watch: NodeJS.Timeout | undefined;
let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  ready = false;
  clearInterval(watch);
  health.close();
  // Let an email or form that is already in flight record its result.
  await boss.stop({ graceful: true, timeout: 30_000 }).catch((error: unknown) => log.error("worker_stop_failed", { error }));
  process.exit(code);
}
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));
// The local start command asks this way, because Windows cannot send a polite signal.
process.on("message", (message) => { if (message === "stop") void stop(0); });

start().catch((error: unknown) => {
  log.error("worker_start_failed", { error });
  void stop(1);
});
