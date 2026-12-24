import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { results } from "./settings";

const web = join(__dirname, "..", "..");

/** Starts the real product and stops it after the last test. Its output is in product.log, next to the results. */
export default async function setup() {
  const log = join(web, results, "product.log");
  await mkdir(join(web, results), { recursive: true });
  const product = spawn(process.execPath, ["--import", "tsx", "e2e/support/product.mts", log], { cwd: web, stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: true });
  const ended = new Promise<number | null>((resolve) => product.once("exit", resolve));
  await new Promise<void>((resolve, reject) => {
    product.once("message", (message) => { if (message === "ready") resolve(); else reject(new Error(`${String(message)} See ${log}`)); });
    product.once("exit", (code) => reject(new Error(`The product stopped (code ${code}). See ${log}`)));
  });
  return async () => {
    if (product.connected) product.send("stop");
    if (await ended) throw new Error("The product did not end well. See " + log);
  };
}
