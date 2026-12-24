import { db } from "../server/db/client";
import { ingestOverdue } from "../server/jobs/ingest";
import { enqueue } from "../server/queue/client";

/** Work that should not wait for its next scheduled time after the worker starts. */
export async function queueOverdueWork(): Promise<void> {
  if (await ingestOverdue(db)) await enqueue("jobs.ingest", {}, { key: "ingest" });
}
