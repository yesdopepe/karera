import { savedAssistantConversations } from "@/server/assistant/saved-db";
import { createSavedConversationHandlers } from "@/server/assistant/saved-http";
import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const handlers = createSavedConversationHandlers({
  async getUserId(request) {
    return (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null;
  },
  trustedOrigins: () => getAuthRuntimeConfig().trustedOrigins,
  storage: savedAssistantConversations,
});

export const { GET, PUT, DELETE } = handlers;
