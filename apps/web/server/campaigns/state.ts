import { and, eq, inArray, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { auditEvents, campaigns, messages, workflows } from "../db/schema";
import type { CampaignStopReason, MessageStopReason } from "./contract";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Reader = Pick<Database, "select">;
export type Campaign = typeof campaigns.$inferSelect;
export type Message = typeof messages.$inferSelect;

/**
 * Every change to a user's campaigns takes this lock first. The daily limit and
 * "one first email per person" span campaigns, so a row lock is not enough.
 */
export async function lockUserCampaigns(tx: Transaction, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"karera.campaigns:" + userId}::text, 0))`);
}

export async function audit(tx: Transaction, event: {
  userId: string; workflowId: string | null; type: string; outcome?: string; requestId?: string; metadata: Record<string, unknown>;
}) {
  await tx.insert(auditEvents).values({
    userId: event.userId, workflowId: event.workflowId, requestId: event.requestId,
    eventType: "outreach." + event.type, outcome: event.outcome ?? "success", metadata: event.metadata,
  });
}

/** Cancels emails that have not been claimed. An email already on its way is left alone. */
export async function stopQueued(tx: Transaction, filter: { campaignId: string; contactId?: string }, reason: MessageStopReason, now: Date) {
  const stopped = await tx.update(messages).set({ status: "cancelled", stopReason: reason, scheduledAt: null, updatedAt: now }).where(and(
    eq(messages.campaignId, filter.campaignId), eq(messages.status, "queued"),
    filter.contactId ? eq(messages.contactId, filter.contactId) : undefined,
  )).returning({ id: messages.id });
  return stopped.length;
}

const workflowStatus = { completed: "completed", cancelled: "cancelled", failed: "failed" } as const;

export async function closeCampaign(tx: Transaction, campaign: Campaign, status: keyof typeof workflowStatus, reason: CampaignStopReason | null, now: Date) {
  await tx.update(campaigns).set({ status, stopReason: reason, updatedAt: now }).where(eq(campaigns.id, campaign.id));
  if (campaign.workflowId) {
    await tx.update(workflows).set({ status: workflowStatus[status], updatedAt: now, version: sql`${workflows.version} + 1` })
      .where(and(eq(workflows.id, campaign.workflowId), inArray(workflows.status, ["draft", "running", "waiting_approval"])));
  }
  await audit(tx, { userId: campaign.userId, workflowId: campaign.workflowId, type: "campaign." + status, metadata: { campaignId: campaign.id, reason } });
}

export async function pauseCampaign(tx: Transaction, campaign: Campaign, reason: CampaignStopReason, now: Date) {
  const paused = await tx.update(campaigns).set({ status: "paused", stopReason: reason, updatedAt: now })
    .where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, "active"))).returning({ id: campaigns.id });
  if (paused.length) {
    await audit(tx, { userId: campaign.userId, workflowId: campaign.workflowId, type: "campaign.paused", metadata: { campaignId: campaign.id, reason } });
  }
}

export async function pauseActiveCampaigns(tx: Transaction, userId: string, reason: CampaignStopReason, now: Date) {
  const active = await tx.select().from(campaigns).where(and(eq(campaigns.userId, userId), eq(campaigns.status, "active")));
  for (const campaign of active) await pauseCampaign(tx, campaign, reason, now);
}

/** Closes an active campaign once nothing is waiting or on its way. */
export async function completeIfDone(tx: Transaction, campaignId: string, now: Date) {
  const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, campaignId));
  if (campaign?.status !== "active") return;
  const [open] = await tx.select({ id: messages.id }).from(messages)
    .where(and(eq(messages.campaignId, campaignId), inArray(messages.status, ["queued", "sending"]))).limit(1);
  if (!open) await closeCampaign(tx, campaign, "completed", null, now);
}
