import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, lte, ne } from "drizzle-orm";

import type { Database } from "../db/client";
import { approvals, campaigns, gmailConnections, messages, suppressions, workflows } from "../db/schema";
import type { GmailProvider } from "../mail/connection";
import { MailUnavailableError } from "../mail/provider";
import { outgoingTextSchema, subjectSchema } from "../mail/rules";
import { logger } from "../observability/logger";
import { enqueue } from "../queue/client";
import { campaignApprovalAction, maxRecipients, readFollowUpConfig } from "./contract";
import { CampaignError, draftEmails, isDraft, lockCampaign, planDraft, type Actor } from "./drafts";
import { deliveryPolicy, recipientBlocker, type DeliveryPolicy } from "./eligibility";
import { approvalExpiry, campaignHash, firstEmailTime } from "./plan";
import { audit, closeCampaign, completeIfDone, pauseCampaign, stopQueued, type Transaction } from "./state";

/**
 * Starts due emails without waiting for the next minute. The message row is the
 * record of what must be sent; the sync job picks up anything missed here, so a
 * queue that is briefly away must not undo an approval.
 */
export async function wakeQueue(messageIds: string[]) {
  try {
    for (const messageId of messageIds) await enqueue("outreach.send", { messageId }, { key: messageId });
  } catch (error) {
    logger.warn("campaign_wake_failed", { error });
  }
}

async function dueIds(tx: Transaction, campaignId: string, now: Date) {
  const due = await tx.select({ id: messages.id }).from(messages)
    .where(and(eq(messages.campaignId, campaignId), eq(messages.status, "queued"), lte(messages.scheduledAt, now)));
  return due.map(({ id }) => id);
}

async function requireMailbox(gmail: GmailProvider, userId: string) {
  try {
    const mailbox = await gmail.open(userId);
    return { address: mailbox.address, cursor: await mailbox.currentCursor() };
  } catch (error) {
    if (!(error instanceof MailUnavailableError)) throw error;
    if (error.reason === "token_rejected") await gmail.expireToken(userId);
    if (error.reason === "reconnect") await gmail.markReconnect(userId);
    if (error.reason === "temporary" || error.reason === "token_rejected") {
      throw new CampaignError("PRECONDITION_FAILED", "Google did not answer. Nothing was approved or sent. Try again in a minute.");
    }
    throw new CampaignError("PRECONDITION_FAILED", error.reason === "reconnect"
      ? "Google no longer lets Karera send from your account. Reconnect Gmail, then approve again."
      : "Connect Gmail before you approve this campaign.");
  }
}

/** One decision for every email on screen. The hash proves which version the person read. */
export async function approveCampaign(db: Database, gmail: GmailProvider, actor: Actor, input: { campaignId: string; expectedHash: string }, policy: DeliveryPolicy = deliveryPolicy()) {
  const mailbox = await requireMailbox(gmail, actor.userId);
  const due = await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, actor.userId, input.campaignId);
    if (!isDraft(campaign)) {
      const [earlier] = campaign.approvalId
        ? await tx.select({ hash: approvals.payloadHash }).from(approvals).where(eq(approvals.id, campaign.approvalId)) : [];
      // A double click or a repeated request approves nothing twice.
      if (earlier?.hash === input.expectedHash) return [];
      throw new CampaignError("CONFLICT", "This campaign was already decided.");
    }
    const [connection] = await tx.select().from(gmailConnections).where(eq(gmailConnections.userId, actor.userId));
    if (connection?.email !== mailbox.address) throw new CampaignError("PRECONDITION_FAILED", "Your Gmail account changed. Check the campaign again.");

    const rows = await draftEmails(tx, campaign.id);
    if (!rows.length) throw new CampaignError("PRECONDITION_FAILED", "This campaign has no emails.");
    if (rows.length > maxRecipients) throw new CampaignError("PRECONDITION_FAILED", `A campaign can have up to ${maxRecipients} people.`);
    const plan = planDraft(campaign, connection.email, actor.userName, rows);
    const payloadHash = campaignHash(plan);
    if (payloadHash !== input.expectedHash) {
      throw new CampaignError("PRECONDITION_FAILED", "Something in this campaign changed after you opened it. Read the current version, then approve.");
    }
    if (new Set(rows.map(({ message }) => message.recipient.toLowerCase())).size !== rows.length) {
      throw new CampaignError("PRECONDITION_FAILED", "The same address appears twice. Remove one of the emails.");
    }
    for (const { message } of rows) {
      const blocker = await recipientBlocker(tx, {
        userId: actor.userId, contactId: message.contactId, recipient: message.recipient, sender: connection.email, policy, firstMessageId: message.id,
      });
      if (blocker) throw new CampaignError("PRECONDITION_FAILED", "One of the recipients cannot be emailed. Remove the marked email, then approve.");
    }
    for (const { contactId, sequence, subject, body } of plan.emails) {
      const problem = subjectSchema.safeParse(subject).error ?? outgoingTextSchema.safeParse(body).error;
      if (!problem) continue;
      const name = rows.find(({ message }) => message.contactId === contactId)?.contact.name ?? "one person";
      throw new CampaignError("PRECONDITION_FAILED", `${sequence ? `Follow-up ${sequence}` : "The email"} to ${name} cannot be sent as it is. ${problem.issues[0]?.message ?? "Edit it, then approve."}`);
    }

    const now = new Date();
    const config = readFollowUpConfig(campaign.followUpConfig);
    const start = config.startAt && Date.parse(config.startAt) > now.getTime() ? new Date(config.startAt) : now;
    const workflowId = await runningWorkflow(tx, actor.userId, campaign.workflowId, campaign.id, now);
    const [approval] = await tx.insert(approvals).values({
      workflowId, userId: actor.userId, actionType: campaignApprovalAction, status: "approved", payload: plan, payloadHash,
      decisionPayload: { decision: "approve" }, decidedAt: now, expiresAt: approvalExpiry(plan, start),
    }).returning({ id: approvals.id });
    if (!approval) throw new Error("Approval was not stored");

    for (const [index, { message }] of rows.entries()) {
      const planned = plan.emails.filter(({ contactId }) => contactId === message.contactId);
      const [first, ...followUps] = planned;
      if (!first) throw new Error("Approved plan is incomplete");
      await tx.update(messages).set({
        status: "queued", recipient: first.recipient, subject: first.subject, body: first.body,
        scheduledAt: firstEmailTime(index, campaign.dailyLimit, start), updatedAt: now,
      }).where(eq(messages.id, message.id));
      if (followUps.length) {
        await tx.insert(messages).values(followUps.map((email) => ({
          campaignId: campaign.id, contactId: email.contactId, kind: "follow_up" as const, sequence: email.sequence, status: "queued" as const,
          recipient: email.recipient, subject: email.subject, body: email.body, idempotencyKey: `campaign:${campaign.id}:${email.contactId}:${email.sequence}`,
        })));
      }
    }
    await tx.update(campaigns).set({
      status: "active", stopReason: null, approvalId: approval.id, workflowId, senderEmail: connection.email, startedAt: now, updatedAt: now,
      followUpConfig: config,
    }).where(eq(campaigns.id, campaign.id));

    // Nothing sent yet means nothing to catch up on, so watch from this moment.
    const [watched] = await tx.select({ id: messages.id }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
      .where(and(eq(campaigns.userId, actor.userId), ne(campaigns.id, campaign.id), isNotNull(messages.claimedAt))).limit(1);
    if (!watched) await tx.update(gmailConnections).set({ historyId: mailbox.cursor }).where(eq(gmailConnections.userId, actor.userId));

    await audit(tx, { ...actor, workflowId, type: "campaign.approved", metadata: { campaignId: campaign.id, approvalId: approval.id, emails: plan.emails.length } });
    return dueIds(tx, campaign.id, now);
  });
  await wakeQueue(due);
}

async function runningWorkflow(tx: Transaction, userId: string, workflowId: string | null, campaignId: string, now: Date) {
  if (workflowId) {
    const [reused] = await tx.update(workflows).set({ status: "running", updatedAt: now })
      .where(and(eq(workflows.id, workflowId), eq(workflows.userId, userId), inArray(workflows.status, ["draft", "running", "waiting_approval"])))
      .returning({ id: workflows.id });
    if (reused) return reused.id;
  }
  const id = randomUUID();
  await tx.insert(workflows).values({ id, userId, type: "outreach", status: "running", state: { kind: campaignApprovalAction, campaignId } });
  return id;
}

export async function pauseByUser(db: Database, actor: Actor, campaignId: string) {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, actor.userId, campaignId);
    if (campaign.status === "paused") return;
    if (campaign.status !== "active") throw new CampaignError("CONFLICT", "Only a running campaign can be paused.");
    await pauseCampaign(tx, campaign, "user", new Date());
  });
}

export async function resumeCampaign(db: Database, gmail: GmailProvider, actor: Actor, campaignId: string) {
  const mailbox = await requireMailbox(gmail, actor.userId);
  const due = await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, actor.userId, campaignId);
    if (campaign.status === "active") return [];
    if (campaign.status !== "paused") throw new CampaignError("CONFLICT", "Only a paused campaign can continue.");
    if (campaign.senderEmail !== mailbox.address) {
      throw new CampaignError("PRECONDITION_FAILED", `You approved this campaign for ${campaign.senderEmail}. Connect that Gmail account to continue, or cancel the campaign.`);
    }
    const now = new Date();
    await tx.update(messages).set({ attempts: 0, failureCode: null }).where(and(eq(messages.campaignId, campaign.id), eq(messages.status, "queued")));
    // Emails that came due during the pause leave one by one, not all at once.
    const overdue = await tx.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.campaignId, campaign.id), eq(messages.status, "queued"), lte(messages.scheduledAt, now))).orderBy(asc(messages.scheduledAt), asc(messages.id));
    for (const [index, { id }] of overdue.entries()) {
      await tx.update(messages).set({ scheduledAt: firstEmailTime(index, campaign.dailyLimit, now), updatedAt: now }).where(eq(messages.id, id));
    }
    await tx.update(campaigns).set({ status: "active", stopReason: null, updatedAt: now }).where(eq(campaigns.id, campaign.id));
    await audit(tx, { ...actor, workflowId: campaign.workflowId, type: "campaign.resumed", metadata: { campaignId } });
    await completeIfDone(tx, campaign.id, now);
    return dueIds(tx, campaign.id, now);
  });
  await wakeQueue(due);
}

export async function cancelCampaign(db: Database, actor: Actor, campaignId: string) {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, actor.userId, campaignId);
    if (campaign.status === "cancelled") return;
    if (isDraft(campaign)) throw new CampaignError("CONFLICT", "This campaign was never approved. Delete the draft instead.");
    const now = new Date();
    if (campaign.status !== "active" && campaign.status !== "paused") throw new CampaignError("CONFLICT", "This campaign has already ended.");
    await stopQueued(tx, { campaignId }, "user", now);
    await closeCampaign(tx, campaign, "cancelled", "user", now);
  });
}

/** The person looked in their Sent folder. Neither answer sends anything again. */
export async function resolveUnknown(db: Database, actor: Actor, input: { campaignId: string; messageId: string; sent: boolean }) {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, actor.userId, input.campaignId);
    const [message] = await tx.select().from(messages).where(and(eq(messages.id, input.messageId), eq(messages.campaignId, campaign.id)));
    if (!message) throw new CampaignError("NOT_FOUND", "Email not found.");
    if (message.status !== "outcome_unknown") throw new CampaignError("CONFLICT", "The result of this email is already known.");
    const now = new Date();
    await tx.update(messages).set(input.sent
      ? { status: "sent", sentAt: message.claimedAt ?? now, failureCode: null, updatedAt: now }
      : { status: "failed", claimedAt: null, failureCode: "not_sent", updatedAt: now }).where(eq(messages.id, message.id));
    // Without Gmail's conversation id a follow-up would start a new conversation.
    await stopQueued(tx, { campaignId: campaign.id, contactId: message.contactId }, input.sent ? "conversation_missing" : "earlier_not_sent", now);
    await audit(tx, { ...actor, workflowId: campaign.workflowId, type: "message.resolved", metadata: { messageId: message.id, sent: input.sent } });
    await completeIfDone(tx, campaign.id, now);
  });
}

/** Stops everything for one address and remembers never to write to it again. */
export async function suppressAddress(tx: Transaction, userId: string, email: string, reason: "opt_out" | "bounce", now: Date) {
  const address = email.toLowerCase();
  await tx.insert(suppressions).values({ userId, email: address, reason }).onConflictDoNothing();
  const queued = await tx.select({ campaignId: messages.campaignId, contactId: messages.contactId }).from(messages)
    .innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(and(eq(campaigns.userId, userId), eq(messages.recipient, address), eq(messages.status, "queued")));
  const touched = new Map(queued.map((row) => [row.campaignId + row.contactId, row]));
  for (const row of touched.values()) await stopQueued(tx, row, reason === "bounce" ? "bounce" : "opted_out", now);
  for (const campaignId of new Set([...touched.values()].map((row) => row.campaignId))) await completeIfDone(tx, campaignId, now);
}

export async function blockRecipient(db: Database, actor: Actor, input: { campaignId: string; contactId: string }) {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, actor.userId, input.campaignId);
    const [message] = await tx.select().from(messages).where(and(eq(messages.campaignId, campaign.id), eq(messages.contactId, input.contactId))).limit(1);
    if (!message) throw new CampaignError("NOT_FOUND", "Recipient not found.");
    await suppressAddress(tx, actor.userId, message.recipient, "opt_out", new Date());
    await audit(tx, { ...actor, workflowId: campaign.workflowId, type: "recipient.blocked", metadata: { campaignId: campaign.id, contactId: input.contactId } });
  });
}
