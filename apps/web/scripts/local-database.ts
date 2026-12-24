import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";

export const localDatabaseDir = fileURLToPath(new URL("../../../.karera-db/", import.meta.url));

/**
 * A real PostgreSQL 17 without Docker, for this computer only: it listens on
 * the loopback address, and its password is public. Never keep real data on it
 * on a shared computer.
 */
export async function startLocalDatabase({ port, databases, directory = localDatabaseDir, fresh = false }: {
  port: number; databases: readonly string[]; directory?: string; fresh?: boolean;
}) {
  if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error("The database port must be 1024-65535");
  if (fresh) await rm(directory, { recursive: true, force: true });
  const problems: string[] = [];
  const server = new EmbeddedPostgres({
    databaseDir: directory, port, user: "karera", password: "karera", persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: (line: unknown) => { if (/FATAL|PANIC/.test(String(line))) problems.push(String(line).trim()); }, onError: () => undefined,
  });
  if (!existsSync(join(directory, "PG_VERSION"))) await server.initialise();
  await server.start().catch(() => { throw new Error(problems.at(-1) ?? `PostgreSQL did not start on port ${port}. Is something else using it?`); });
  const client = server.getPgClient("postgres", "127.0.0.1");
  await client.connect();
  for (const name of databases) {
    const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
    if (!rowCount) await server.createDatabase(name);
  }
  await client.end();
  return { stop: () => stopCleanly(directory).catch(() => server.stop()) };
}

/** The library ends the process by force on Windows. pg_ctl lets it save its state first. */
async function stopCleanly(directory: string) {
  const packageName = `@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
  const require = createRequire(createRequire(import.meta.url).resolve("embedded-postgres"));
  const tool = join(dirname(require.resolve(packageName)), "..", "native", "bin", process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");
  await promisify(execFile)(tool, ["stop", "-D", directory, "-m", "fast", "-w", "-t", "20"], { windowsHide: true });
}

/** Kept beside the database, so people stay signed in after a restart. Ignored by Git. */
export async function localAuthSecret(directory = localDatabaseDir): Promise<string> {
  const file = join(directory, "..", ".karera-local", "auth-secret");
  const saved = await readFile(file, "utf8").catch(() => "");
  if (saved.length >= 32) return saved;
  const secret = randomBytes(32).toString("hex");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, secret, { mode: 0o600 });
  return secret;
}
