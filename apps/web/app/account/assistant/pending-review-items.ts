import type { ApplicationRunView } from "@/server/assistant/runs/application-run-service";
import { campaignPlanId, type CampaignPlanSummary } from "../../../server/outreach/campaign-plan-contract";
import { assistantWorkspaceHref, isGreenhouseWorkspaceJob, workspaceHref } from "./workspace-href";

export type PendingOutreach = { items: { workflowId: string; title: string }[]; hasMore: boolean };
export type PendingReviewItem = { key: string; title: string; detail: string; href: string };
export const pendingOutreachRequestPath = "/api/trpc/outreach.pending";
export const campaignPlanSummaryPath = "/api/assistant/campaign-plans?summary=1";

export function campaignPlanRouteSelection(ids: readonly string[]) {
  if (!ids.length) return { kind: "none" } as const;
  const id = ids.length === 1 ? campaignPlanId.safeParse(ids[0]) : null;
  return id?.success ? { kind: "plan", id: id.data.toLowerCase() } as const : { kind: "invalid" } as const;
}

export function savedCampaignPlanItems(plans: readonly CampaignPlanSummary[]): PendingReviewItem[] {
  return plans.flatMap(({ id, name }) => {
    const plan = campaignPlanRouteSelection([id]);
    return plan.kind === "plan" && name.trim()
      ? [{ key: "campaign:" + plan.id, title: name,
          detail: "Saved plan · No delivery approval or schedule",
          href: workspaceHref("campaign", { plan: plan.id }) }]
      : [];
  });
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pendingReviewItems(task: ApplicationRunView | null, outreach: PendingOutreach | null): PendingReviewItem[] {
  const items: PendingReviewItem[] = [];
  if (task?.state === "review_ready" && isGreenhouseWorkspaceJob(task.review.jobId)) {
    items.push({
      key: "application:" + task.review.jobId,
      title: task.review.title,
      detail: "Greenhouse · Saved application preview · Not submitted",
      href: assistantWorkspaceHref("/account/application-preview/greenhouse/" + task.review.jobId, { inlineApplication: true }),
    });
  }
  for (const draft of outreach?.items ?? []) {
    if (!uuid.test(draft.workflowId) || !draft.title.trim()) continue;
    items.push({
      key: "outreach:" + draft.workflowId,
      title: draft.title,
      detail: "Outreach draft · Awaiting review · Not sent",
      href: "/account/assistant?review=outreach&draft=" + draft.workflowId + "&inline=1",
    });
  }
  return items;
}
