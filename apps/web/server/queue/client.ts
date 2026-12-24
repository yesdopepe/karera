import type { SQL } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";

import { parseDatabaseConnection } from "../db/connection";
import { logger } from "../observability/logger";
import { queues, type QueueName, type QueuePayload } from "./queues";

export const queueSchema = "karera_queue";

export function createBoss(options: { env?: Record<string, string | undefined>; worker: boolean }) {
  const env = options.env ?? process.env;
  // pg-boss needs session features, so prefer the direct connection over a
  // transaction pooler when both are configured.
  const connection = parseDatabaseConnection(env.DATABASE_MIGRATION_URL || env.DATABASE_URL, env.DATABASE_SSL_CA_BASE64);
  const boss = new PgBoss({
    ...connection, schema: queueSchema, max: options.worker ? 4 : 1, application_name: "karera-queue",
    // Only the worker owns schema creation, maintenance and schedules.
    migrate: options.worker, supervise: options.worker, schedule: options.worker,
  });
  boss.on("error", (error) => logger.error("queue_error", { error }));
  return boss;
}

let started: Promise<PgBoss> | undefined;
export function queueClient() {
  started ??= (async () => {
    const boss = createBoss({ worker: false });
    await boss.start();
    return boss;
  })().catch((error: unknown) => { started = undefined; throw error; });
  return started;
}

type Executor = { execute: (query: SQL) => Promise<{ rows: Record<string, unknown>[] }> };

/** Binds pg-boss's positional SQL to a Drizzle transaction, without string interpolation. */
function transactionDb(tx: Executor) {
  return {
    async executeSql(text: string, values: unknown[] = []) {
      const parts = text.split(/\$(\d+)/);
      const query = sql.join(parts.map((part, index) =>
        index % 2 ? sql`${sql.param(values[Number(part) - 1])}` : sql.raw(part)));
      return { rows: (await tx.execute(query)).rows };
    },
  };
}

/**
 * Pass the current transaction so the job exists only if the row it refers to
 * commits. The key collapses duplicates of the same work.
 */
export async function enqueue<N extends QueueName>(name: N, payload: QueuePayload<N>, options: { key: string; startAfter?: Date; tx?: Executor }) {
  const { payload: schema, options: queueOptions } = queues[name];
  const boss = await queueClient();
  return boss.send(name, schema.parse(payload), {
    ...queueOptions, singletonKey: options.key, startAfter: options.startAfter,
    ...(options.tx ? { db: transactionDb(options.tx) } : {}),
  });
}
