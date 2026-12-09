import { createServer } from "node:http";
import pg from "pg";
import { parseDatabaseConnection } from "../server/db/connection.ts";
import { createOperationsObserver } from "./operations-observer.mjs";

const pool = new pg.Pool({
  ...parseDatabaseConnection(process.env.DATABASE_URL, process.env.DATABASE_SSL_CA_BASE64),
  max: 1,
  connectionTimeoutMillis: 4_000,
  statement_timeout: 4_000,
  options: "-c default_transaction_read_only=on",
});
const log = (record) => console.log(JSON.stringify({ service: "karera-operations", ...record }));
pool.on("error", () => log({ event: "db_pool_unavailable" }));
const observer = createOperationsObserver((sql) => pool.query(sql), log);
const health = createServer((request, response) => {
  const isLive = request.url === "/health";
  const isReady = request.url === "/ready" && observer.ready(Date.now());
  response.writeHead(isLive || isReady ? 200 : request.url === "/ready" ? 503 : 404, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify({ status: isLive ? "ok" : isReady ? "ready" : "unavailable" }));
});
let stopping = false;
let timer;
async function tick() {
  const delay = await observer.poll(Date.now());
  if (!stopping) timer = setTimeout(tick, delay);
}
function stop() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  health.close();
  void pool.end();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
health.on("error", () => {
  log({ event: "worker_health_listener_failed" });
  process.exitCode = 1;
  stop();
});
health.listen(3101, "127.0.0.1", tick);
