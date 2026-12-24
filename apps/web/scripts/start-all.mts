// Starts the whole product on this computer with one command and no Docker:
// database, web app, worker and preference service. Ctrl+C stops all of it.
//   pnpm start:all          the production build, made first when there is none
//   pnpm dev:all            the same with live reload
//   --port 3000             web port. KARERA_WORKER_PORT (3101) and KARERA_PREFERENCE_PORT (8000) move the others.
//   --build                 makes the production build again
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { migrateDatabase } from "../server/db/migrate";
import { localAuthSecret } from "./local-database";
import { localDatabaseUrl } from "./local-database-url";
import { portIsOpen, startProduct } from "./services";

const { values } = parseArgs({ options: { port: { type: "string", default: "3000" }, dev: { type: "boolean", default: false }, build: { type: "boolean", default: false } } });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1024 || port > 65_535) {
  console.error("Choose a port from 1024 to 65535, for example --port 3100.");
  process.exit(1);
}

const say = (service: string, line: string) => console.log(`${service.padEnd(18)} ${line}`);
const url = process.env.DATABASE_URL?.trim() || localDatabaseUrl(Number(process.env.KARERA_DEV_DB_PORT ?? 5432), "karera");
const { hostname, port: databasePort } = new URL(url);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
const running = local && await portIsOpen(Number(databasePort || 5432));
// The database that starts here has one fixed login, so another address keeps its own server.
const database = local && !running ? {} : undefined;
const origin = `http://localhost:${port}`;
const env = {
  ...process.env,
  DATABASE_URL: database ? localDatabaseUrl(Number(databasePort || 5432), new URL(url).pathname.slice(1)) : url,
  ...(local ? { DATABASE_MIGRATION_URL: "" } : {}),
  DATABASE_MAX_CONNECTIONS: local ? "8" : process.env.DATABASE_MAX_CONNECTIONS,
  BETTER_AUTH_URL: origin, NEXT_PUBLIC_APP_URL: origin,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET?.trim() || await localAuthSecret(),
  KARERA_APPLICATION_RUNS: process.env.KARERA_APPLICATION_RUNS || "1",
  KARERA_RESUME_VAULT: process.env.KARERA_RESUME_VAULT || "1",
};

const webDir = fileURLToPath(new URL("..", import.meta.url));
if (!values.dev && (values.build || !existsSync(webDir + ".next/BUILD_ID"))) {
  say("karera", "Making the production build. This takes a few minutes.");
  execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { cwd: webDir, env: { ...env, NODE_ENV: "production" }, stdio: "inherit" });
}

const interrupted = new Promise<null>((resolve) => { for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => resolve(null)); });
const starting = startProduct({
  env, database, web: values.dev ? "dev" : "production", say, ports: { web: port, worker: Number(process.env.KARERA_WORKER_PORT || 3101), preference: Number(process.env.KARERA_PREFERENCE_PORT || 8000) },
  prepare: async (settings) => {
    // A shared database is changed on purpose, never because someone started the app.
    if (local) await migrateDatabase(settings);
    else say("karera", "DATABASE_URL is not on this computer. Run “pnpm db:migrate” yourself when it needs an update.");
  },
});

let code = 0;
try {
  const product = await Promise.race([interrupted, starting]);
  if (product) {
    say("karera", `Ready. Open ${origin}`);
    await Promise.race([interrupted, product.broken]);
  }
} catch (error) {
  say("karera", error instanceof Error ? error.message : String(error));
  code = 1;
}
say("karera", "Stopping");
await starting.then((product) => product.stop(), () => undefined);
process.exit(code);
