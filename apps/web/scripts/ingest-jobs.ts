import "dotenv/config";
import { writeFile } from "node:fs/promises";

import { captureJobs, freezeBenchmark } from "../server/leads/job-corpus";

const usage = `Usage: pnpm --filter @karera/web jobs:ingest [--snapshot NEW_FILE [--sample-per-board N]]
Without options, reads every enabled board into the database in DATABASE_URL.
--snapshot writes a frozen metadata file for evaluation instead, without a database.`;

async function freeze(path: string, samplePerBoard: number | null) {
  const manifest = freezeBenchmark(await captureJobs(), samplePerBoard);
  // Never replace an earlier snapshot: evaluation results refer to it.
  await writeFile(path, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  return { jobs: manifest.jobs.length, manifestSha256: manifest.manifestSha256 };
}

async function run(args: string[]): Promise<unknown> {
  if (args[0] === "--snapshot" && args[1] && (args.length === 2 || (args.length === 4 && args[2] === "--sample-per-board"))) {
    const sample = args.length === 4 ? Number(args[3]) : null;
    if (sample === null || (Number.isInteger(sample) && sample >= 1 && sample <= 500)) return freeze(args[1], sample);
  }
  if (args.length) throw new Error(usage);
  const [{ db, pool }, { ingestBoards }] = await Promise.all([import("../server/db/client"), import("../server/jobs/ingest")]);
  try { return await ingestBoards(db); } finally { await pool.end(); }
}

run(process.argv.slice(2)).then(
  (result) => { process.stdout.write(JSON.stringify(result, null, 2) + "\n"); },
  (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    process.stderr.write((/^(Usage:|DATABASE_|No job board|Cannot freeze|Sample size)/.test(message) ? message : "Job ingest failed. Check the database and try again.") + "\n");
    process.exitCode = 1;
  },
);
