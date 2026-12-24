import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { startLocalDatabase } from "./local-database";

const webDir = fileURLToPath(new URL("..", import.meta.url));
const preferenceDir = fileURLToPath(new URL("../../../services/preference-service/", import.meta.url));
const run = promisify(execFile);

type Env = Record<string, string | undefined>;
export type Say = (service: string, line: string) => void;
export type ProductOptions = {
  /** Settings for every part. DATABASE_URL must be a loopback address when `database` is set. */
  env: Env;
  /** Settings that only the worker gets. */
  workerEnv?: Env;
  ports: { web: number; worker: number; preference: number };
  /** Starts PostgreSQL too. Leave it out to use one that is already running. */
  database?: { directory?: string; fresh?: boolean };
  web: "dev" | "production";
  /** Runs once the database answers, before anything uses it. */
  prepare: (env: Env) => Promise<void>;
  say: Say;
};
type Service = { name: string; process: ChildProcess; stop: () => Promise<void> };

export const portIsOpen = (port: number) => new Promise<boolean>((resolve) => {
  const socket = createConnection({ host: "127.0.0.1", port });
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

/** Starts everything Karera needs, waits until each part answers, and stops it in reverse order. */
export async function startProduct({ env: given, workerEnv, ports, database, web, prepare, say }: ProductOptions) {
  const stops: (() => Promise<void>)[] = [];
  const stop = async () => {
    // The web server goes first, so nothing new arrives while the worker finishes.
    for (const next of stops.splice(0).reverse()) await next().catch((error: unknown) => say("karera", String(error)));
  };
  let failed: (error: Error) => void = () => undefined;
  /** Rejects when a part ends by itself. */
  const broken = new Promise<never>((_, reject) => { failed = reject; });
  broken.catch(() => undefined);

  try {
    for (const [name, port] of Object.entries(ports)) if (await portIsOpen(port)) throw new Error(`Port ${port} for the ${name} is already in use.`);
    const env: Env = { ...given, PREFERENCE_SERVICE_URL: `http://127.0.0.1:${ports.preference}`, KARERA_WORKER_PORT: String(ports.worker), NEXT_TELEMETRY_DISABLED: "1" };
    if (database) {
      const url = new URL(env.DATABASE_URL ?? "");
      const server = await startLocalDatabase({ port: Number(url.port || 5432), databases: [url.pathname.slice(1)], ...database });
      stops.push(server.stop);
      say("database", "ready");
    }
    await prepare(env);

    const start = (name: string, command: string, args: string[], cwd: string, ipc = false, own: Env = {}) => {
      const service = startService({ name, command, args, cwd, env: { ...env, ...own }, ipc, say, onEnd: (code) => failed(new Error(`The ${name} stopped (code ${code}).`)) });
      stops.push(service.stop);
      return service;
    };
    const python = await findPython(say);
    if (python) {
      start("preference service", python, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(ports.preference), "--no-access-log", "--log-level", "warning"], preferenceDir);
    } else {
      say("karera", "Python 3.11 or newer was not found, so questions about job preferences will not be available.");
    }
    start("worker", process.execPath, ["--import", "tsx", "worker/index.ts"], webDir, true, workerEnv);
    start("web", process.execPath, ["node_modules/next/dist/bin/next", web === "dev" ? "dev" : "start", "--hostname", "127.0.0.1", "--port", String(ports.web)], webDir);

    await Promise.race([broken, Promise.all([
      python ? answers(`http://127.0.0.1:${ports.preference}/health`) : undefined,
      answers(`http://127.0.0.1:${ports.worker}/ready`),
      answers(`http://127.0.0.1:${ports.web}/api/ready`),
    ])]);
    return { env, stop, broken };
  } catch (error) {
    await stop();
    throw error;
  }
}

function startService({ name, command, args, cwd, env, ipc, say, onEnd }: {
  name: string; command: string; args: string[]; cwd: string; env: Env; ipc: boolean; say: Say; onEnd: (code: number | null) => void;
}): Service {
  const child = spawn(command, args, { cwd, env: env as NodeJS.ProcessEnv, windowsHide: true, stdio: ["ignore", "pipe", "pipe", ...(ipc ? ["ipc" as const] : [])] });
  let stopping = false;
  const ended = new Promise<void>((resolve) => {
    child.once("error", (error) => { say(name, error.message); resolve(); });
    child.once("exit", (code) => { resolve(); if (!stopping) onEnd(code); });
  });
  for (const stream of [child.stdout, child.stderr]) {
    let rest = "";
    stream?.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) say(name, line);
    });
  }
  return { name, process: child, stop: async () => {
    stopping = true;
    if (child.exitCode !== null || child.signalCode !== null) return;
    // Windows has no polite signal, so a part that needs time to finish is told in a message.
    if (ipc && child.connected) child.send("stop"); else child.kill("SIGTERM");
    const force = setTimeout(() => child.kill("SIGKILL"), 35_000);
    await ended;
    clearTimeout(force);
  } };
}

async function answers(url: string) {
  for (const end = Date.now() + 180_000; Date.now() < end;) {
    if (await fetch(url, { signal: AbortSignal.timeout(60_000) }).then(({ ok }) => ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("No answer from " + url);
}

const hasPackages = (python: string) => run(python, ["-c", "import sys, fastapi, numpy, pydantic, uvicorn; assert sys.version_info >= (3, 11)"], { windowsHide: true })
  .then(() => true, () => false);

/** Uses a Python that already has the packages. Otherwise it makes a private one next to the service, once. */
async function findPython(say: Say): Promise<string | null> {
  const own = join(preferenceDir, ".venv", ...(process.platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"]));
  const candidates = [process.env.KARERA_PYTHON?.trim(), own, "python3", "python"].filter((name): name is string => Boolean(name));
  for (const python of candidates) if (await hasPackages(python)) return python;
  for (const python of candidates) {
    if (python === own || !await run(python, ["-c", "import sys; assert sys.version_info >= (3, 11)"], { windowsHide: true }).then(() => true, () => false)) continue;
    say("karera", "Installing the preference service. This happens once and needs the internet.");
    if (!existsSync(own)) await run(python, ["-m", "venv", join(preferenceDir, ".venv")], { windowsHide: true });
    await run(own, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "."], { cwd: preferenceDir, windowsHide: true });
    return own;
  }
  return null;
}
