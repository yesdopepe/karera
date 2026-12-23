import type { ApplicationRunView } from "@/server/assistant/runs/application-run-service";
import { assistantWorkspaceHref, isGreenhouseWorkspaceJob } from "./workspace-href";

export type PendingOutreach = { items: { researchId: string; title: string }[]; hasMore: boolean };
export type PendingReviewItem = { key: string; title: string; detail: string; href: string };
export const pendingOutreachRequestPath = "/api/trpc/outreach.pending";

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
    if (!uuid.test(draft.researchId) || !draft.title.trim()) continue;
    items.push({
      key: "outreach:" + draft.researchId,
      title: draft.title,
      detail: "Outreach draft · Not in a campaign yet · Not sent",
      href: "/account/outreach/" + draft.researchId,
    });
  }
  return items;
}
