// Runs one benchmark script with the key from an env file, without putting it on a command line.
// node --env-file=<path to .env> live.mjs label_pool.py --live
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const name = "KARERA_ASSISTANT_TOGETHER_API_KEY";
const [script, ...args] = process.argv.slice(2);
if (!script) throw new Error("Name the script to run.");
// Pass on this one value only, not the rest of the env file.
const env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, HOME: process.env.HOME,
  PYTHONIOENCODING: "utf-8", [name]: process.env[name] ?? "" };
const run = spawnSync(process.env.PYTHON ?? "python", [join(dirname(fileURLToPath(import.meta.url)), script), ...args],
  { stdio: "inherit", env });
process.exit(run.status ?? 1);
