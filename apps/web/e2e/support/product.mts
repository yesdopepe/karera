// Runs the product for the tests in its own process, on a new and empty database.
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startProduct } from "../../scripts/services";
import { migrateDatabase } from "../../server/db/migrate";
import { startModel } from "./model";
import { modelOrigin, ports, testEnvironment, webMode } from "./settings";

const logFile = process.argv[2] ?? "product.log";
const log = createWriteStream(logFile);
const env = testEnvironment();
const directory = await mkdtemp(join(tmpdir(), "karera-e2e-"));
const remove = () => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
const stopped = new Promise<void>((resolve) => {
  process.once("message", () => resolve());
  process.once("disconnect", () => resolve());
});

const model = await startModel(Number(new URL(modelOrigin).port));
try {
  const product = await startProduct({
    // Approving works as usual. The worker is the only part that submits, and it may not.
    env, workerEnv: { KARERA_APPLICATION_SUBMIT: "off" }, ports, web: webMode, database: { directory },
    prepare: migrateDatabase, say: (service, line) => { log.write(`${service}: ${line}\n`); },
  });
  process.send?.("ready");
  await Promise.race([stopped, product.broken]).catch((error: unknown) => { log.write(String(error) + "\n"); process.exitCode = 1; });
  await product.stop();
  await new Promise<void>((resolve) => log.end(resolve));
  // Every address, password and secret in the tests is invented, and none of them may be in the logs.
  const leaked = (await readFile(logFile, "utf8")).split("\n").filter((line) => /@(?:[\w-]+\.)?example\.|correct-horse|a-long-example-password/.test(line) || line.includes(env.BETTER_AUTH_SECRET ?? "-"));
  if (leaked.length) {
    console.error(`${leaked.length} log lines contain personal data or a secret. The first one starts with: ${leaked[0]?.slice(0, 160)}`);
    process.exitCode = 1;
  }
} catch (error) {
  process.send?.(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
await model.stop();
await remove();
if (process.connected) process.disconnect();
