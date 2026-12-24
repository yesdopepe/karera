// One command for both checks:
//   node evaluation/campaign/run.mjs            fault injection (about 18 minutes)
//   node evaluation/campaign/run.mjs --browser  the same feature in a real browser
// Starts a throwaway PostgreSQL unless DATABASE_URL already names a disposable one.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const require = createRequire(join(web, "package.json"));
const script = process.argv.includes("--browser") ? "journey.mts" : "faults.mts";

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: web, env: { ...process.env, ...env }, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function throwawayDatabase() {
  const { default: EmbeddedPostgres } = await import(pathToFileURL(require.resolve("embedded-postgres")).href);
  const databaseDir = await mkdtemp(join(tmpdir(), "karera-campaign-eval-"));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir, port, user: "karera", password: "karera", persistent: true, onLog: () => {}, onError: () => {},
    initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
  });
  await server.initialise();
  await server.start();
  await server.createDatabase("karera_eval");
  return {
    url: `postgresql://karera:karera@127.0.0.1:${port}/karera_eval`,
    async stop() {
      await server.stop();
      await rm(databaseDir, { recursive: true, force: true });
    },
  };
}

const database = process.env.DATABASE_URL ? null : await throwawayDatabase();
let code = 1;
try {
  const env = { KARERA_DISPOSABLE_TEST_DB: "1", DATABASE_MIGRATION_URL: "", ...(database ? { DATABASE_URL: database.url } : {}) };
  code = await run([join(web, "node_modules/drizzle-kit/bin.cjs"), "migrate"], env);
  if (code === 0) code = await run(["--import", "tsx", fileURLToPath(new URL(script, import.meta.url)), ...process.argv.slice(2)], env);
} finally {
  await database?.stop();
}
process.exitCode = code;
