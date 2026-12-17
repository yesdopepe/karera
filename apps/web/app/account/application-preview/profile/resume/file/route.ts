import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";

import { createResumeHandlers } from "../http";
import { readSavedResume, removeResume, resumeVaultEnabled, saveResume } from "../persistence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const { GET, POST, DELETE } = createResumeHandlers({
  enabled: resumeVaultEnabled,
  getUserId: async (request) => (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null,
  trustedOrigins: () => getAuthRuntimeConfig().trustedOrigins,
  read: readSavedResume,
  save: saveResume,
  remove: removeResume,
});
