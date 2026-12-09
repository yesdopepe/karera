import { readFile } from "node:fs/promises";
import pg from "pg";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { parseDatabaseConnection } from "../server/db/connection.ts";

const pool = new pg.Pool({
  ...parseDatabaseConnection(process.env.DATABASE_URL, process.env.DATABASE_SSL_CA_BASE64),
  max: 1,
  connectionTimeoutMillis: 5_000,
});
try {
  await pool.query(await readFile(new URL("./sql/application-run-ownership.sql", import.meta.url), "utf8"));
  await new PostgresSaver(pool, undefined, { schema: "karera_agent" }).setup();
  console.log(JSON.stringify({ event: "application_checkpoints_ready" }));
} catch {
  console.error(JSON.stringify({ event: "application_checkpoints_setup_failed" }));
  process.exitCode = 1;
} finally {
  await pool.end();
}
