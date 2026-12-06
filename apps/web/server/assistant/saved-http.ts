import { readBoundedJson } from "../http/read-bounded-json";

import type { AssistantExchange, SavedAssistantConversation } from "./contract";
import { deleteRequestSchema, parseSavedExchanges, saveRequestSchema } from "./saved-contract";

const maxBodyBytes = 60_000;
const noStore = { "Cache-Control": "no-store" };
const changedElsewhere = "The saved copy changed in another tab. Resume the current saved copy before trying again.";

type Storage = {
  read: (userId: string) => Promise<SavedAssistantConversation | null>;
  write: (userId: string, revision: string | null, exchanges: AssistantExchange[]) => Promise<SavedAssistantConversation | null>;
  remove: (userId: string, revision: string) => Promise<boolean>;
};

type Dependencies = {
  getUserId: (request: Request) => Promise<string | null>;
  trustedOrigins: () => readonly string[];
  storage: Storage;
};

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: noStore });
}

export function createSavedConversationHandlers(deps: Dependencies) {
  async function handle(request: Request, operation: "read" | "write" | "delete") {
    try {
      const userId = await deps.getUserId(request);
      if (!userId) return json({ error: "Sign in to manage saved conversations." }, 401);

      const origin = request.headers.get("origin");
      if ((origin && !deps.trustedOrigins().includes(origin)) || (!origin && operation !== "read")) {
        return json({ error: "This request did not come from an allowed workspace origin." }, 403);
      }
      if (operation === "read") {
        const conversation = await deps.storage.read(userId);
        return json({ conversation });
      }

      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
        return json({ error: "Send a JSON conversation request." }, 415);
      }
      const body = await readBoundedJson(request, maxBodyBytes);
      if (body === "too-large") return json({ error: "The conversation is too large to save." }, 413);
      if (body === "invalid") return json({ error: "The conversation request is not valid JSON." }, 400);

      if (operation === "delete") {
        const parsed = deleteRequestSchema.safeParse(body.value);
        if (!parsed.success) return json({ error: "The saved copy revision is invalid." }, 400);
        const deleted = await deps.storage.remove(userId, parsed.data.revision);
        return deleted ? json({ deleted: true }) : json({ error: changedElsewhere }, 409);
      }

      const parsed = saveRequestSchema.safeParse(body.value);
      const exchanges = parsed.success ? parseSavedExchanges(parsed.data.exchanges) : null;
      if (!parsed.success || !exchanges) return json({ error: "This conversation does not match the supported save limits." }, 400);
      const next = await deps.storage.write(userId, parsed.data.revision, exchanges);
      return next ? json({ conversation: next }) : json({ error: changedElsewhere }, 409);
    } catch {
      return json({ error: "Saved conversations are temporarily unavailable." }, 503);
    }
  }

  return {
    GET: (request: Request) => handle(request, "read"),
    PUT: (request: Request) => handle(request, "write"),
    DELETE: (request: Request) => handle(request, "delete"),
  };
}
