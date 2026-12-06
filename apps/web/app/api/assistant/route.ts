import { eq } from "drizzle-orm";

import { createAssistantPost } from "@/server/assistant/http";
import { createPreviewAssistantProvider } from "@/server/assistant/preview-provider";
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
  provider: () => createPreviewAssistantProvider(),
  async hasSavedProfile(userId) {
    const [profile] = await db.select({ id: candidateProfiles.id }).from(candidateProfiles)
      .where(eq(candidateProfiles.userId, userId)).limit(1);
    return Boolean(profile);
  },
});
