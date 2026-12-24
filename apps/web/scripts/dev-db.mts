// Only the local database, for running tests or the web app by itself.
//   pnpm db:dev            Ctrl+C stops it
//   pnpm db:dev --reset    deletes the local data first
import { startLocalDatabase } from "./local-database";

const port = Number(process.env.KARERA_DEV_DB_PORT ?? 5432);
const databases = ["karera", "karera_test"];
const server = await startLocalDatabase({ port, databases, fresh: process.argv.includes("--reset") });
console.log(`PostgreSQL is ready on 127.0.0.1:${port} (databases: ${databases.join(", ")})`);

const idle = setInterval(() => undefined, 2 ** 30);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await server.stop();
  clearInterval(idle);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
