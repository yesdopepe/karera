import { z } from "zod";
import { readBoundedJson } from "../http/read-bounded-json";

import { ASSISTANT_MAX_MESSAGE_LENGTH, ASSISTANT_MAX_TURNS } from "./contract";
import type { AssistantProvider } from "./provider";

const MAX_BODY_BYTES = 32768;
const noStore = { "Cache-Control": "no-store" };
const requestSchema = z.object({
  turns: z.array(z.string().trim().min(1).max(ASSISTANT_MAX_MESSAGE_LENGTH)).min(1).max(ASSISTANT_MAX_TURNS),
  // Configured workspaces interpret eligible search turns automatically.
  // Older clients may still explicitly request local-only handling.
  allowExternalInterpretation: z.boolean().default(true),
  priorLeadInterpretations: z.array(z.object({
    turn: z.number().int().min(0).max(ASSISTANT_MAX_TURNS - 2),
    intent: z.unknown(),
  }).strict()).max(ASSISTANT_MAX_TURNS - 1).optional(),
}).strict();

type Dependencies = {
  getUserId: (request: Request) => Promise<string | null>;
  trustedOrigins: () => readonly string[];
  provider: (userId: string) => AssistantProvider;
  hasSavedProfile: (userId: string) => Promise<boolean>;
};

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

export function createAssistantPost(deps: Dependencies) {
  return async function POST(request: Request) {
    try {
      const userId = await deps.getUserId(request);
      if (!userId) return json({ error: "Sign in to use the assistant." }, 401);

      const origin = request.headers.get("origin");
      if (!origin || !deps.trustedOrigins().includes(origin)) {
        return json({ error: "This conversation request did not come from an allowed workspace origin." }, 403);
      }
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
        return json({ error: "Send a JSON conversation request." }, 415);
      }
      const body = await readBoundedJson(request, MAX_BODY_BYTES);
      if (body === "too-large") return json({ error: "This conversation request is too large." }, 413);
      if (body === "invalid") return json({ error: "This conversation request is not valid JSON." }, 400);
      const parsed = requestSchema.safeParse(body.value);
      if (!parsed.success) return json({ error: "The conversation is empty or exceeds the supported limits." }, 400);

      const response = await deps.provider(userId).reply(parsed.data.turns, {
        hasSavedProfile: () => deps.hasSavedProfile(userId),
      }, {
        allowExternalInterpretation: parsed.data.allowExternalInterpretation,
        priorLeadInterpretations: parsed.data.priorLeadInterpretations,
      });
      return json(response);
    } catch {
      return json({ error: "The assistant is unavailable. Try again in a moment." }, 503);
    }
  };
}
