import { and, asc, eq, inArray, ne } from "drizzle-orm";

import type { Database } from "../db/client";
import { campaigns, companies, contacts, messageClaims, messages, outreachDrafts } from "../db/schema";
import { readFollowUpConfig, maxRecipients, type FollowUpStep } from "./contract";
import { planCampaign, type PlanSettings } from "./plan";
import { audit, lockUserCampaigns, type Campaign, type Reader, type Transaction } from "./state";

export type CampaignErrorCode = "NOT_FOUND" | "CONFLICT" | "PRECONDITION_FAILED" | "BAD_REQUEST";
/** The message is shown to the person. */
export class CampaignError extends Error {
  readonly code: CampaignErrorCode;
  constructor(code: CampaignErrorCode, message: string) {
    super(message);
    this.name = "CampaignError";
    this.code = code;
  }
}

export type Actor = { userId: string; userName: string; requestId?: string };

export async function lockCampaign(tx: Transaction, userId: string, campaignId: string): Promise<Campaign> {
  await lockUserCampaigns(tx, userId);
  const [campaign] = await tx.select().from(campaigns).where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, userId))).for("update");
  if (!campaign) throw new CampaignError("NOT_FOUND", "Campaign not found.");
  return campaign;
}

export const isDraft = (campaign: Campaign) => campaign.status === "draft" || campaign.status === "waiting_approval";

export async function lockDraft(tx: Transaction, userId: string, campaignId: string) {
  const campaign = await lockCampaign(tx, userId, campaignId);
  if (!isDraft(campaign)) throw new CampaignError("CONFLICT", "This campaign was already approved, so its emails can no longer be edited.");
  return campaign;
}

/** One row per person: the first email of the draft, in the order it was written. */
export async function draftEmails(db: Reader, campaignId: string) {
  return db.select({ message: messages, contact: contacts, company: companies.name }).from(messages)
    .innerJoin(contacts, eq(contacts.id, messages.contactId)).innerJoin(companies, eq(companies.id, contacts.companyId))
    .where(and(eq(messages.campaignId, campaignId), eq(messages.kind, "initial"), eq(messages.status, "draft")))
    .orderBy(asc(messages.createdAt), asc(messages.id));
}

export function planSettings(campaign: Campaign, sender: string, senderName: string): PlanSettings {
  return {
    campaignId: campaign.id, sender, senderName, dailyLimit: campaign.dailyLimit,
    followUpEnabled: campaign.followUpEnabled, config: readFollowUpConfig(campaign.followUpConfig),
  };
}

export function planDraft(campaign: Campaign, sender: string, senderName: string, rows: Awaited<ReturnType<typeof draftEmails>>) {
  return planCampaign(planSettings(campaign, sender, senderName), rows.map(({ message, contact }) => ({
    contactId: message.contactId, recipient: message.recipient.toLowerCase(), name: contact.name, subject: message.subject, body: message.body,
  })));
}

export async function updateSettings(db: Database, actor: Actor, input: {
  campaignId: string; name: string; dailyLimit: number; followUpEnabled: boolean; steps: FollowUpStep[]; startAt: string | null;
}) {
  await db.transaction(async (tx) => {
    const campaign = await lockDraft(tx, actor.userId, input.campaignId);
    if (input.startAt && Date.parse(input.startAt) > Date.now() + 90 * 86_400_000) {
      throw new CampaignError("BAD_REQUEST", "Choose a start within the next 90 days.");
    }
    await tx.update(campaigns).set({
      name: input.name, dailyLimit: input.dailyLimit, followUpEnabled: input.followUpEnabled,
      followUpConfig: { steps: input.steps, startAt: input.startAt }, updatedAt: new Date(),
    }).where(eq(campaigns.id, campaign.id));
  });
}

export async function updateDraftEmail(db: Database, actor: Actor, input: { campaignId: string; messageId: string; subject: string; body: string }) {
  await db.transaction(async (tx) => {
    const campaign = await lockDraft(tx, actor.userId, input.campaignId);
    const [message] = await tx.select().from(messages)
      .where(and(eq(messages.id, input.messageId), eq(messages.campaignId, campaign.id), eq(messages.status, "draft")));
    if (!message) throw new CampaignError("NOT_FOUND", "This email is no longer in the campaign.");
    const now = new Date();
    await tx.update(messages).set({ subject: input.subject, body: input.body, updatedAt: now }).where(eq(messages.id, message.id));
    // Evidence supports exact words. Once those words are gone, so is the link.
    const claims = await tx.select().from(messageClaims).where(eq(messageClaims.messageId, message.id));
    const before = message.subject + "\n" + message.body;
    const after = input.subject + "\n" + input.body;
    const lost = claims.filter(({ claimText }) => before.includes(claimText) && !after.includes(claimText)).map(({ id }) => id);
    if (lost.length) await tx.delete(messageClaims).where(inArray(messageClaims.id, lost));
    await tx.update(campaigns).set({ updatedAt: now }).where(eq(campaigns.id, campaign.id));
  });
}

export async function removeRecipient(db: Database, actor: Actor, input: { campaignId: string; messageId: string }) {
  await db.transaction(async (tx) => {
    const campaign = await lockDraft(tx, actor.userId, input.campaignId);
    const rows = await draftEmails(tx, campaign.id);
    const removed = rows.find(({ message }) => message.id === input.messageId)?.message;
    if (!removed) throw new CampaignError("NOT_FOUND", "This email is no longer in the campaign.");
    if (rows.length === 1) throw new CampaignError("BAD_REQUEST", "This is the only email. Delete the campaign instead.");
    await tx.delete(messages).where(eq(messages.id, input.messageId));
    // The written email is a draft of its company again, as after deleting a campaign.
    await tx.update(outreachDrafts).set({ campaignId: null }).where(and(eq(outreachDrafts.campaignId, campaign.id), eq(outreachDrafts.contactId, removed.contactId)));
    await tx.update(campaigns).set({ updatedAt: new Date() }).where(eq(campaigns.id, campaign.id));
  });
}

/** Moves the emails of several drafts into the first one, so one approval covers them. */
export async function combineDrafts(db: Database, actor: Actor, campaignIds: string[]) {
  return db.transaction(async (tx) => {
    const ids = [...new Set(campaignIds)];
    const drafts: Campaign[] = [];
    for (const id of ids) drafts.push(await lockDraft(tx, actor.userId, id));
    const [target, ...others] = drafts;
    if (!target || !others.length) throw new CampaignError("BAD_REQUEST", "Choose at least two drafts.");
    const rows: Awaited<ReturnType<typeof draftEmails>> = [];
    for (const { id } of drafts) rows.push(...await draftEmails(tx, id));
    if (new Set(rows.map(({ message }) => message.recipient.toLowerCase())).size !== rows.length) {
      throw new CampaignError("BAD_REQUEST", "Two of these drafts are for the same person. Keep one of them.");
    }
    if (rows.length > maxRecipients) throw new CampaignError("BAD_REQUEST", `A campaign can have up to ${maxRecipients} people.`);
    const now = new Date();
    await tx.update(messages).set({ campaignId: target.id, updatedAt: now })
      .where(and(inArray(messages.campaignId, others.map(({ id }) => id)), eq(messages.status, "draft")));
    // Otherwise the company would show these emails as not in any campaign, even after they were sent.
    await tx.update(outreachDrafts).set({ campaignId: target.id }).where(inArray(outreachDrafts.campaignId, others.map(({ id }) => id)));
    await tx.delete(campaigns).where(and(inArray(campaigns.id, others.map(({ id }) => id)), ne(campaigns.id, target.id)));
    await tx.update(campaigns).set({ updatedAt: now }).where(eq(campaigns.id, target.id));
    await audit(tx, { ...actor, workflowId: target.workflowId, type: "campaign.combined", metadata: { campaignId: target.id, drafts: ids.length } });
    return { campaignId: target.id };
  });
}

/** Nothing was approved or sent, so nothing has to be kept. The emails and their claims go with the row. */
export async function deleteDraft(db: Database, actor: Actor, campaignId: string) {
  await db.transaction(async (tx) => {
    const campaign = await lockDraft(tx, actor.userId, campaignId);
    await tx.delete(campaigns).where(eq(campaigns.id, campaign.id));
    await audit(tx, { ...actor, workflowId: campaign.workflowId, type: "campaign.deleted", metadata: { campaignId } });
  });
}
