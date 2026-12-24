// Runs the product for the tests in its own process, on a new and empty database.
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startProduct } from "../../scripts/services";
import { migrateDatabase } from "../../server/db/migrate";
import { ports, testEnvironment, webMode } from "./settings";

const log = createWriteStream(process.argv[2] ?? "product.log");
const directory = await mkdtemp(join(tmpdir(), "karera-e2e-"));
const remove = () => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
const stopped = new Promise<void>((resolve) => {
  process.once("message", () => resolve());
  process.once("disconnect", () => resolve());
});

try {
  const product = await startProduct({
    env: testEnvironment(), ports, web: webMode, database: { directory },
    prepare: migrateDatabase, say: (service, line) => { log.write(`${service}: ${line}\n`); },
  });
  process.send?.("ready");
  await Promise.race([stopped, product.broken]).catch((error: unknown) => { log.write(String(error) + "\n"); process.exitCode = 1; });
  await product.stop();
} catch (error) {
  process.send?.(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
await remove();
if (process.connected) process.disconnect();
