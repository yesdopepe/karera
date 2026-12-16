import { readBoundedJson } from "../http/read-bounded-json";
import { campaignPlanWrite, type CampaignPlan, type CampaignPlanWrite } from "./campaign-plan-contract";

type Dependencies = {
  getUserId(request: Request): Promise<string | null>;
  trustedOrigins(): readonly string[];
  list(userId: string): Promise<CampaignPlan[]>;
  write(userId: string, input: CampaignPlanWrite): Promise<CampaignPlan | null>;
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function createCampaignPlanHandlers(deps: Dependencies) {
  const handle = async (request: Request, writing: boolean) => {
    try {
      const userId = await deps.getUserId(request);
      if (!userId) return json({ error: "Sign in to manage campaign drafts." }, 401);
      const origin = request.headers.get("Origin");
      if ((origin && !deps.trustedOrigins().includes(origin)) || (!origin && writing)) {
        return json({ error: "This request did not come from an allowed workspace origin." }, 403);
      }
      if (!writing) return json({ drafts: await deps.list(userId) });
      if (request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
        return json({ error: "Send a JSON campaign plan." }, 415);
      }
      const body = await readBoundedJson(request, 4096);
      if (body === "too-large") return json({ error: "The campaign plan is too large." }, 413);
      const parsed = body === "invalid" ? null : campaignPlanWrite.safeParse(body.value);
      if (!parsed?.success) return json({ error: "Check the name, audience, and follow-up days." }, 400);
      const draft = await deps.write(userId, parsed.data);
      return draft ? json({ draft }) : json({ error: "This draft changed or is no longer available. Reopen the latest saved draft before editing." }, 409);
    } catch {
      return json({ error: "Campaign drafts are temporarily unavailable." }, 503);
    }
  };
  return { GET: (request: Request) => handle(request, false), PUT: (request: Request) => handle(request, true) };
}
