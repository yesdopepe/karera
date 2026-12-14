import { Pool } from "pg";
import { getApprovedApplicationContact } from "@/app/account/application-preview/profile/persistence";
import { getApprovedCvFacts } from "@/app/account/application-preview/profile/cv/persistence";
import { pool } from "@/server/db/client";
import { parseDatabaseConnection } from "@/server/db/connection";
import { getGreenhouseQuestions } from "@/server/leads/greenhouse-questions";
import { findPublicLeads } from "@/server/leads/public-leads";
import { createApplicationRunService } from "./application-run-service";

let runtime: ReturnType<typeof createApplicationRunService> | undefined;

export async function applicationRunsAvailable() {
  if (process.env.KARERA_APPLICATION_RUNS !== "1" || process.env.VERCEL_ENV === "production") return false;
  try {
    const { rows } = await pool.query(`select
      to_regclass('karera_agent.application_run_owners') is not null and
      to_regclass('karera_agent.application_run_owners_single_owner_idx') is not null and
      to_regclass('karera_agent.checkpoints') is not null and
      to_regclass('karera_agent.checkpoint_blobs') is not null and
      to_regclass('karera_agent.checkpoint_writes') is not null as ready`);
    return rows[0]?.ready === true;
  } catch {
    return false;
  }
}

export function applicationRunRuntime() {
  if (runtime) return runtime;
  const connection = parseDatabaseConnection(process.env.DATABASE_URL, process.env.DATABASE_SSL_CA_BASE64);
  const makePool = () => new Pool({
    ...connection, max: 1, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, allowExitOnIdle: true,
  });
  runtime = createApplicationRunService({
    ownerPool: makePool(),
    checkpointPool: makePool(),
    toolsForOwner(ownerId) {
      return {
        searchJobs: findPublicLeads, inspectApplication: getGreenhouseQuestions,
        approvedCvFacts: () => getApprovedCvFacts(ownerId),
        async approvedContact() {
          return (await getApprovedApplicationContact(ownerId))?.contact ?? null;
        },
      };
    },
  });
  return runtime;
}
