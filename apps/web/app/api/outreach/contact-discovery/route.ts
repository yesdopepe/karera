import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";
import { db } from "@/server/db/client";
import { claimHunterLookup } from "@/server/outreach/hunter-contact-budget";
import { createHunterContactHandler } from "@/server/outreach/hunter-contact-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 15;

export const POST = createHunterContactHandler({
  async getUserId(request) {
    return (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null;
  },
  trustedOrigins: () => getAuthRuntimeConfig().trustedOrigins,
  claimLookup: (ownerId) => claimHunterLookup(db, ownerId),
  config: () => ({
    apiKey: process.env.KARERA_HUNTER_API_KEY,
    allowedDomains: process.env.KARERA_HUNTER_ALLOWED_DOMAINS,
  }),
});
