import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";
import { db } from "@/server/db/client";
import { createRankedJobsHandler } from "@/server/assistant/job-ranking-http";
import { claimJobRankingReceipt } from "@/server/assistant/job-ranking-once";
import { readJobRankingSources } from "@/server/assistant/job-ranking-public";
import { claimTogetherAttempt } from "@/server/assistant/together-budget";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = createRankedJobsHandler({
  async getOwner(request) {
    return (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null;
  },
  authConfig: getAuthRuntimeConfig,
  readSources: readJobRankingSources,
  claimReceipt: (owner, proof) => claimJobRankingReceipt(db, owner, proof),
  claimModel: (owner) => claimTogetherAttempt(db, owner),
});
