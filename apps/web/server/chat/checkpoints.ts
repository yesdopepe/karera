import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

import { pool } from "../db/client";

export const checkpointSchema = "karera_agent";

let saver: PostgresSaver | undefined;
/** Uses the app's own pool. The tables are created by scripts/agent-checkpoints.mjs, not by a request. */
export const checkpointer = () => saver ??= new PostgresSaver(pool, undefined, { schema: checkpointSchema });

let ready = false;
export async function checkpointsReady(): Promise<boolean> {
  if (ready) return true;
  const { rows } = await pool.query<{ ready: boolean }>(`select to_regclass('${checkpointSchema}.checkpoints') is not null
    and to_regclass('${checkpointSchema}.checkpoint_writes') is not null and to_regclass('${checkpointSchema}.checkpoint_blobs') is not null as ready`);
  return ready = rows[0]?.ready === true;
}
