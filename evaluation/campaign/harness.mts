import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { FakeGoogle } from "../../apps/web/server/campaigns/test-fixtures/fake-google";

export const webDir = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const reroute = pathToFileURL(fileURLToPath(new URL("./google-reroute.mjs", import.meta.url))).href;

export function requireDisposableDatabase() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const local = url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (!local || !/_(eval|test)$/.test(url.pathname) || process.env.KARERA_DISPOSABLE_TEST_DB !== "1") {
    throw new Error("Use a disposable local database whose name ends in _eval or _test, and set KARERA_DISPOSABLE_TEST_DB=1.");
  }
  return url.href;
}

/** Same settings for this process, the workers and the web server. The secret lives for one run. */
export function evaluationEnv(google: FakeGoogle, allowed: string[], origin = "http://localhost:3102") {
  return {
    DATABASE_URL: requireDisposableDatabase(), DATABASE_MIGRATION_URL: "", KARERA_EVAL_GOOGLE_ORIGIN: google.origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: origin, NEXT_PUBLIC_APP_URL: origin,
    GOOGLE_CLIENT_ID: "evaluation-client", GOOGLE_CLIENT_SECRET: randomBytes(12).toString("hex"),
    KARERA_DELIVERY_MODE: "allowlist", DEMO_ALLOWED_RECIPIENTS: allowed.join(","),
  };
}

export type Running = { process: ChildProcess; lines: string[]; stop: (signal?: NodeJS.Signals) => Promise<void> };

function start(args: string[], env: Record<string, string>): Running {
  const child = spawn(process.execPath, ["--import", reroute, ...args], { cwd: webDir, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const lines: string[] = [];
  const read = (chunk: Buffer) => { lines.push(...chunk.toString("utf8").split("\n").filter(Boolean)); };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  return { process: child, lines, stop: async (signal = "SIGTERM") => { if (child.exitCode === null) child.kill(signal); await ended; } };
}

export async function until<T>(what: string, check: () => Promise<T | null | undefined | false> | T | null | undefined | false, timeoutMs = 60_000, everyMs = 200): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error("Timed out waiting for " + what);
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

async function answers(url: string) {
  return fetch(url, { signal: AbortSignal.timeout(60_000) }).then(({ ok }) => ok, () => false);
}

/** The real worker, as its own process. */
export async function startWorker(env: Record<string, string>, port: number) {
  const running = start(["--import", "tsx", "worker/index.ts"], { ...env, KARERA_WORKER_PORT: String(port) });
  await until("the worker", () => {
    if (running.process.exitCode !== null) throw new Error("The worker stopped:\n" + running.lines.slice(-10).join("\n"));
    return answers(`http://127.0.0.1:${port}/ready`);
  });
  return running;
}

export async function startWeb(env: Record<string, string>, port: number) {
  const running = start(["node_modules/next/dist/bin/next", "dev", "-p", String(port)], env);
  await until("the web server", () => {
    if (running.process.exitCode !== null) throw new Error("The web server stopped:\n" + running.lines.slice(-20).join("\n"));
    return answers(`http://localhost:${port}/api/health`);
  }, 180_000, 1_000);
  return running;
}
