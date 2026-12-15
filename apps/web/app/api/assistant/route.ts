import { eq } from "drizzle-orm";

import { getApprovedApplicationContact } from "@/app/account/application-preview/profile/persistence";
import { getApprovedCvFacts } from "@/app/account/application-preview/profile/cv/persistence";
import { createCareerAgent } from "@/server/assistant/agent";
import { findPublicLeads } from "@/server/leads/public-leads";
import { getGreenhouseQuestions } from "@/server/leads/greenhouse-questions";
import { createAssistantPost } from "@/server/assistant/http";
import { createMeteredPreviewAssistantProvider } from "@/server/assistant/preview-provider";
import { claimTogetherAttempt } from "@/server/assistant/together-budget";
import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";
import { db } from "@/server/db/client";
import { candidateProfiles } from "@/server/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = createAssistantPost({
  async getUserId(request) {
    const session = await auth.api.getSession({ headers: request.headers });
    return session?.user.id ?? null;
  },
  trustedOrigins: () => getAuthRuntimeConfig().trustedOrigins,
  provider: (userId) => createCareerAgent(createMeteredPreviewAssistantProvider(() => claimTogetherAttempt(db, userId)), {
    searchJobs: findPublicLeads,
    inspectApplication: getGreenhouseQuestions,
    approvedCvFacts: () => getApprovedCvFacts(userId),
    async approvedContact() {
      return (await getApprovedApplicationContact(userId))?.contact ?? null;
    },
  }),
  async hasSavedProfile(userId) {
    const [profile] = await db.select({ id: candidateProfiles.id }).from(candidateProfiles)
      .where(eq(candidateProfiles.userId, userId)).limit(1);
    return Boolean(profile);
  },
});
