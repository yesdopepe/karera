import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";
import { listCampaignPlans, readCampaignPlan, writeCampaignPlan } from "@/server/outreach/campaign-plan-db";
import { createCampaignPlanHandlers } from "@/server/outreach/campaign-plan-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const handlers = createCampaignPlanHandlers({
  async getUserId(request) {
    return (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null;
  },
  trustedOrigins: () => getAuthRuntimeConfig().trustedOrigins,
  list: listCampaignPlans,
  read: readCampaignPlan,
  write: writeCampaignPlan,
});

export const { GET, PUT } = handlers;
