import { randomUUID } from "node:crypto";

import { z } from "zod";

import { readBoundedJson } from "@/server/http/read-bounded-json";
import { getAuthRuntimeConfig } from "@/server/auth/config";
import { getServerSession } from "@/server/auth/session";
import { CampaignError, campaignCommand, campaignInput } from "@/server/outreach/campaign";
import { readCampaign, saveNewCampaign, updateCampaign } from "@/server/outreach/campaign-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const submission = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("prepare"), input: campaignInput }).strict(),
  z.object({ operation: z.literal("decide"), id: z.uuid(), command: campaignCommand }).strict(),
]);

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const session = await getServerSession();
  if (!session) return json({ error: "Sign in to review campaigns." }, 401);
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? undefined;
  if (id !== undefined && !z.uuid().safeParse(id).success) return json({ error: "Campaign not found." }, 404);
  const review = await readCampaign(session.user.id, id);
  if (!review && id) return json({ error: "Campaign not found." }, 404);
  return json({ review });
}

export async function POST(request: Request) {
  const session = await getServerSession();
  if (!session) return json({ error: "Sign in to review campaigns." }, 401);

  // Browsers must supply the exact configured origin. Do not trust the Host
  // header or allow custom-scheme origins for authenticated mutations.
  const origin = request.headers.get("origin");
  if (!origin || !getAuthRuntimeConfig().trustedOrigins.includes(origin)) {
    return json({ error: "Open the campaign from the configured Karera address." }, 403);
  }
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return json({ error: "Expected a JSON review request." }, 415);

  const body = await readBoundedJson(request, 4096);
  if (body === "too-large") return json({ error: "The review request is too large." }, 413);
  if (body === "invalid") return json({ error: "Invalid review request." }, 400);
  const parsed = submission.safeParse(body.value);
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Invalid campaign review." }, 400);
  const input = parsed.data;
  const requestId = randomUUID();
  try {
    const review = input.operation === "prepare"
      ? await saveNewCampaign(session.user.id, input.input, requestId)
      : await updateCampaign(session.user.id, input.id, input.command, requestId);
    return json({ review });
  } catch (error) {
    if (error instanceof CampaignError) {
      return json({ error: error.message }, { NOT_FOUND: 404, PRECONDITION_FAILED: 412, CONFLICT: 409 }[error.code]);
    }
    console.error("Campaign decision failed", { requestId });
    return json({ error: "The campaign couldn’t be saved. Try again." }, 500);
  }
}
