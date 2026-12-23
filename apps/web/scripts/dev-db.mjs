// Runs a real PostgreSQL 17 for development and integration tests without Docker.
// Usage: node scripts/dev-db.mjs            (foreground; Ctrl+C stops it)
//        node scripts/dev-db.mjs --reset    (delete the local cluster first)
// Loopback only, with throwaway credentials. Never point it at real data.
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";

const port = Number(process.env.KARERA_DEV_DB_PORT ?? 5432);
if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error("KARERA_DEV_DB_PORT must be 1024-65535");
const databaseDir = fileURLToPath(new URL("../../../.karera-db/", import.meta.url));
if (process.argv.includes("--reset")) await rm(databaseDir, { recursive: true, force: true });

const server = new EmbeddedPostgres({
  databaseDir, port, user: "karera", password: "karera", persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
  onLog: () => {},
  onError: (message) => { if (message) console.error(String(message)); },
});

if (!existsSync(databaseDir + "PG_VERSION")) await server.initialise();
await server.start();
const client = server.getPgClient();
await client.connect();
for (const name of ["karera", "karera_test"]) {
  const found = await client.query("select 1 from pg_database where datname = $1", [name]);
  if (!found.rowCount) await server.createDatabase(name);
}
await client.end();
console.log(`PostgreSQL ready on 127.0.0.1:${port} (databases: karera, karera_test)`);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await server.stop();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 2 ** 30);
