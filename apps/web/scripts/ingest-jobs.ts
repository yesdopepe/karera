import { writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { parseDatabaseConnection } from "../server/db/connection";
import { captureJobs, freezeBenchmark } from "../server/leads/job-corpus";
import { persistJobBatch } from "../server/leads/job-ingest-store";

const usage = "Usage: pnpm --filter @karera/web jobs:ingest [--persist] [--snapshot NEW_FILE [--sample-per-board N]]";
async function run(args: string[]) {
  if (args.includes("--help")) { console.log(usage); return; }
  let persist = false;
  let snapshot: string | null = null;
  let samplePerBoard: number | null = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--persist" && !persist) persist = true;
    else if (args[i] === "--snapshot" && snapshot === null && args[i + 1] && !args[i + 1].startsWith("--")) snapshot = args[++i];
    else if (args[i] === "--sample-per-board" && samplePerBoard === null && /^\d{1,3}$/.test(args[i + 1] ?? "")) {
      samplePerBoard = Number(args[++i]);
    } else throw new Error(usage);
  }
  if ((!persist && snapshot === null) || (snapshot === null && samplePerBoard !== null) ||
      (samplePerBoard !== null && (samplePerBoard < 1 || samplePerBoard > 500))) throw new Error(usage);
  const connection = persist ? parseDatabaseConnection(process.env.DATABASE_URL, process.env.DATABASE_SSL_CA_BASE64) : null;
  const batch = await captureJobs();
  if (!batch.jobs.length) throw new Error("No usable public job observations");
  let exportResult: { jobs: number; manifestSha256: string } | null = null;
  if (snapshot !== null) {
    const manifest = freezeBenchmark(batch, samplePerBoard);
    try { await writeFile(snapshot, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" }); }
    catch { throw new Error("Could not write snapshot: use a new path in an existing writable directory"); }
    exportResult = { jobs: manifest.jobs.length, manifestSha256: manifest.manifestSha256 };
  }
  let stored: Awaited<ReturnType<typeof persistJobBatch>> | null = null;
  if (connection) {
    const pool = new Pool({ ...connection, max: 1, connectionTimeoutMillis: 5_000, allowExitOnIdle: true });
    try { stored = await persistJobBatch(pool, batch); }
    catch { throw new Error("Database ingest failed; confirm the configured target is reachable and migrated"); }
    finally { await pool.end(); }
  }
  console.log(JSON.stringify({ sources: batch.sources, jobs: batch.jobs.length, stored, snapshot: exportResult }, null, 2));
}
// Expected failures are redacted inside run() and parseDatabaseConnection().
void run(process.argv.slice(2)).catch((error: Error) => {
  const message = error.message;
  console.error(/^(Usage:|DATABASE_URL |DATABASE_SSL_CA_BASE64 |No usable public job observations$|Cannot freeze |Could not write snapshot:|Database ingest failed;)/.test(message)
    ? message : "Job ingest failed unexpectedly");
  process.exitCode = 1;
});
