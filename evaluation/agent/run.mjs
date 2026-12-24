// One command for the live evaluation:
//   node --env-file=apps/web/.env evaluation/agent/run.mjs [--model=<name>] [case ids...]
// Starts a throwaway PostgreSQL and asks the real model. A full run costs about US$0.28.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const require = createRequire(join(web, "package.json"));
const { default: EmbeddedPostgres } = await import(pathToFileURL(require.resolve("embedded-postgres")).href);

const port = await new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => { const { port: free } = server.address(); server.close(() => resolve(free)); });
});
const databaseDir = await mkdtemp(join(tmpdir(), "karera-agent-eval-"));
const database = new EmbeddedPostgres({
  databaseDir, port, user: "karera", password: "karera", persistent: true, onLog: () => {}, onError: () => {},
  initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
});
await database.initialise();
await database.start();
try {
  await database.createDatabase("karera_eval");
  // Only the model key is taken from the settings file. Google, Hunter and the real database stay out of reach.
  const env = {
    ...process.env, DATABASE_URL: `postgresql://karera:karera@127.0.0.1:${port}/karera_eval`, DATABASE_MIGRATION_URL: "", DATABASE_SSL_CA_BASE64: "", KARERA_DISPOSABLE_TEST_DB: "1",
    GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", KARERA_HUNTER_API_KEY: "", KARERA_DELIVERY_MODE: "allowlist", DEMO_ALLOWED_RECIPIENTS: "",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: "http://localhost:3108", NEXT_PUBLIC_APP_URL: "http://localhost:3108",
  };
  process.exitCode = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("evaluate.mts", import.meta.url)), ...process.argv.slice(2)], { cwd: web, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
} finally {
  await database.stop();
  await rm(databaseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
