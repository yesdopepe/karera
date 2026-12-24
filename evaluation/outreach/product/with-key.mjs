// Runs run.mts or judge.mts with the model key from an env file and nothing else from it, on a local throwaway database.
//   node --env-file=<path to .env> evaluation/outreach/product/with-key.mjs run [case ids]
//   node --env-file=<path to .env> evaluation/outreach/product/with-key.mjs judge
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [script, ...args] = process.argv.slice(2);
if (script !== "run" && script !== "judge") throw new Error("Say run or judge.");
const database = process.env.KARERA_EVAL_DATABASE_URL ?? "postgresql://karera:karera@127.0.0.1:5432/karera_test";
const { hostname, pathname } = new URL(database);
if (hostname !== "127.0.0.1" || !/_(eval|test)$/.test(pathname)) throw new Error("KARERA_EVAL_DATABASE_URL must be a local database whose name ends in _eval or _test.");
const name = "KARERA_ASSISTANT_TOGETHER_API_KEY";
if (!process.env[name]) throw new Error("The model key is missing.");
const run = spawnSync(process.execPath, ["--import", "tsx", fileURLToPath(new URL(script + ".mts", import.meta.url)), ...args], {
  cwd: fileURLToPath(new URL("../../../apps/web/", import.meta.url)), stdio: "inherit",
  env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, DATABASE_URL: database, KARERA_DISPOSABLE_TEST_DB: "1", [name]: process.env[name] },
});
process.exit(run.status ?? 1);
