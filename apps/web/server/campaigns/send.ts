import { and, asc, eq, isNotNull, or } from "drizzle-orm";

import type { Database } from "../db/client";
import { approvals, campaigns, messages, workflows } from "../db/schema";
import { MailUnavailableError, type Mailbox, type MailProvider, type OutgoingMail, type SendOutcome } from "../mail/provider";
import { hashPayload } from "../security/payload-hash";
import { campaignApprovalAction, type CampaignStopReason, type MessageStopReason } from "./contract";
import { planSettings } from "./drafts";
import { nextFreeSlot, recipientBlocker, type DeliveryPolicy } from "./eligibility";
import { campaignHash, followUpTime, payloadFromRows, type CampaignPayload } from "./plan";
import { applySignal, readSignal } from "./signals";
import { audit, closeCampaign, completeIfDone, lockUserCampaigns, pauseCampaign, stopQueued, type Campaign, type Message, type Transaction } from "./state";

const minuteMs = 60_000;
const maxAttempts = 6;
const backoffMinutes = [2, 10, 30, 60, 180];

export type SendDeps = { db: Database; mail: MailProvider; policy: () => DeliveryPolicy; now?: () => Date };
/** Closed labels for logs and the fault-injection report. */
export type SendResult = "nothing_due" | "held" | "skipped" | "stopped" | "rescheduled" | "paused" | "sent" | "failed" | "unknown";

type Ready = { campaign: Campaign; message: Message; payload: CampaignPayload };
type Decision = { done: SendResult } | { ready: Ready };

/** Runs one change under the user's lock, with fresh rows. */
async function withMessage<T>(db: Database, messageId: string, work: (tx: Transaction, campaign: Campaign, message: Message) => Promise<T>): Promise<T | null> {
  return db.transaction(async (tx) => {
    const [reference] = await tx.select({ campaignId: messages.campaignId, userId: campaigns.userId }).from(messages)
      .innerJoin(campaigns, eq(campaigns.id, messages.campaignId)).where(eq(messages.id, messageId));
    if (!reference) return null;
    await lockUserCampaigns(tx, reference.userId);
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, reference.campaignId)).for("update");
    const [message] = await tx.select().from(messages).where(eq(messages.id, messageId)).for("update");
    return campaign && message ? work(tx, campaign, message) : null;
  });
}

async function approvedPayload(tx: Transaction, campaign: Campaign, now: Date): Promise<CampaignPayload | "approval_changed" | "approval_expired"> {
  if (!campaign.approvalId || !campaign.senderEmail) return "approval_changed";
  const [approval] = await tx.select().from(approvals).where(and(
    eq(approvals.id, campaign.approvalId), eq(approvals.userId, campaign.userId), eq(approvals.actionType, campaignApprovalAction),
  ));
  if (approval?.status !== "approved" || hashPayload(approval.payload) !== approval.payloadHash) return "approval_changed";
  const payload = approval.payload as unknown as CampaignPayload;
  const rows = await tx.select().from(messages).where(eq(messages.campaignId, campaign.id));
  // The rows are what would be sent, so they must still be what was approved.
  if (campaignHash(payloadFromRows(planSettings(campaign, campaign.senderEmail, payload.senderName), rows)) !== approval.payloadHash) return "approval_changed";
  if (approval.expiresAt && approval.expiresAt <= now) return "approval_expired";
  return payload;
}

async function skip(tx: Transaction, campaign: Campaign, message: Message, reason: MessageStopReason, now: Date) {
  await tx.update(messages).set({ status: "skipped", stopReason: reason, scheduledAt: null, updatedAt: now }).where(eq(messages.id, message.id));
  await stopQueued(tx, { campaignId: campaign.id, contactId: message.contactId }, "earlier_not_sent", now);
  await audit(tx, { userId: campaign.userId, workflowId: campaign.workflowId, type: "message.skipped", outcome: "blocked", metadata: { messageId: message.id, reason } });
  await completeIfDone(tx, campaign.id, now);
}

async function stopCampaign(tx: Transaction, campaign: Campaign, reason: CampaignStopReason, now: Date) {
  await stopQueued(tx, { campaignId: campaign.id }, reason === "workflow_cancelled" ? "workflow_cancelled" : "campaign_stopped", now);
  await closeCampaign(tx, campaign, reason === "workflow_cancelled" ? "cancelled" : "failed", reason, now);
}

/** Every rule that must hold at the moment of sending. Changes state only when a rule fails. */
async function decide(tx: Transaction, campaign: Campaign, message: Message, policy: DeliveryPolicy, now: Date): Promise<Decision> {
  if (message.status !== "queued" || !message.scheduledAt || message.scheduledAt > now) return { done: "nothing_due" };
  if (campaign.status !== "active") return { done: "held" };
  if (campaign.workflowId) {
    const [workflow] = await tx.select({ status: workflows.status }).from(workflows).where(eq(workflows.id, campaign.workflowId));
    if (workflow?.status === "cancelled") {
      await stopCampaign(tx, campaign, "workflow_cancelled", now);
      return { done: "stopped" };
    }
  }
  const payload = await approvedPayload(tx, campaign, now);
  if (typeof payload === "string") {
    await stopCampaign(tx, campaign, payload, now);
    return { done: "stopped" };
  }

  const [answered] = await tx.select({ bouncedAt: messages.bouncedAt }).from(messages).where(and(
    eq(messages.campaignId, campaign.id), eq(messages.contactId, message.contactId), or(isNotNull(messages.repliedAt), isNotNull(messages.bouncedAt)),
  )).limit(1);
  if (answered) {
    await stopQueued(tx, { campaignId: campaign.id, contactId: message.contactId }, answered.bouncedAt ? "bounce" : "reply", now);
    await completeIfDone(tx, campaign.id, now);
    return { done: "stopped" };
  }
  if (message.sequence > 0) {
    const [previous] = await tx.select().from(messages).where(and(
      eq(messages.campaignId, campaign.id), eq(messages.contactId, message.contactId), eq(messages.sequence, message.sequence - 1),
    ));
    if (previous?.status === "queued" || previous?.status === "sending" || previous?.status === "outcome_unknown") return { done: "held" };
    if (previous?.status !== "sent") {
      await skip(tx, campaign, message, "earlier_not_sent", now);
      return { done: "skipped" };
    }
  }
  const blocker = await recipientBlocker(tx, {
    userId: campaign.userId, contactId: message.contactId, recipient: message.recipient, sender: campaign.senderEmail, policy,
    firstMessageId: message.kind === "initial" ? message.id : undefined,
  });
  if (blocker) {
    await skip(tx, campaign, message, blocker === "own_address" ? "not_allowed" : blocker, now);
    return { done: "skipped" };
  }
  const freeAt = await nextFreeSlot(tx, campaign.userId, payload.dailyLimit, now);
  if (freeAt) {
    await tx.update(messages).set({ scheduledAt: freeAt, updatedAt: now }).where(eq(messages.id, message.id));
    return { done: "rescheduled" };
  }
  return { ready: { campaign, message, payload } };
}

/** Puts an email that was certainly not sent back in line, or gives up after several tries. */
async function reschedule(tx: Transaction, campaign: Campaign, message: Message, attempts: number, waitMs: number | undefined, code: string, now: Date): Promise<SendResult> {
  if (attempts >= maxAttempts) {
    await tx.update(messages).set({ status: "queued", claimedAt: null, failureCode: code, scheduledAt: now, updatedAt: now }).where(eq(messages.id, message.id));
    await pauseCampaign(tx, campaign, "gmail_refused", now);
    return "paused";
  }
  const delay = Math.max(waitMs ?? 0, (backoffMinutes[Math.min(attempts, backoffMinutes.length) - 1] ?? 2) * minuteMs);
  await tx.update(messages).set({
    status: "queued", claimedAt: null, attempts, failureCode: code, scheduledAt: new Date(now.getTime() + delay), updatedAt: now,
  }).where(eq(messages.id, message.id));
  return "rescheduled";
}

/** Reads the conversation just before a follow-up: a reply stops it, and Gmail's own ids keep it in the thread. */
async function threadFor(mailbox: Mailbox, message: Message, firstThreadId: string | null) {
  if (!firstThreadId) return { missing: true } as const;
  const headers = await mailbox.readThread(firstThreadId);
  const signal = readSignal(headers, { sender: mailbox.address, recipient: message.recipient });
  if (signal) return { signal } as const;
  const own = headers.filter(({ labels, messageIdHeader }) => labels.includes("SENT") && messageIdHeader);
  const last = own.at(-1);
  if (!last?.messageIdHeader) return { missing: true } as const;
  const references = own.flatMap(({ messageIdHeader }) => messageIdHeader ? [messageIdHeader] : []);
  return { thread: { id: firstThreadId, inReplyTo: last.messageIdHeader, references } } as const;
}

/**
 * Sends one email at most once: check, read what is needed from Gmail, check
 * again and claim under the lock, COMMIT, call Gmail once, record the result.
 */
export async function sendCampaignMessage(deps: SendDeps, messageId: string): Promise<SendResult> {
  const clock = deps.now ?? (() => new Date());
  const { db, mail } = deps;

  const first = await withMessage(db, messageId, (tx, campaign, message) => decide(tx, campaign, message, deps.policy(), clock()));
  if (!first) return "nothing_due";
  if ("done" in first) return first.done;
  const { userId } = first.ready.campaign;

  let mailbox: Mailbox;
  let thread: OutgoingMail["thread"];
  try {
    mailbox = await mail.open(userId);
    if (mailbox.address !== first.ready.payload.sender) {
      await withMessage(db, messageId, (tx, campaign) => pauseCampaign(tx, campaign, "gmail_changed", clock()));
      return "paused";
    }
    if (first.ready.message.sequence > 0) {
      const [opening] = await db.select({ threadId: messages.providerThreadId }).from(messages).where(and(
        eq(messages.campaignId, first.ready.campaign.id), eq(messages.contactId, first.ready.message.contactId), eq(messages.sequence, 0),
      )).orderBy(asc(messages.sequence));
      const found = await threadFor(mailbox, first.ready.message, opening?.threadId ?? null);
      if (found.signal) {
        const { signal } = found;
        await db.transaction((tx) => applySignal(tx, { userId, recipient: first.ready.message.recipient, signal, now: clock() }));
        return "stopped";
      }
      if (found.missing) {
        await withMessage(db, messageId, (tx, campaign, message) => message.status === "queued"
          ? skip(tx, campaign, message, "conversation_missing", clock()) : Promise.resolve());
        return "skipped";
      }
      thread = found.thread;
    }
  } catch (error) {
    if (!(error instanceof MailUnavailableError)) throw error;
    return beforeClaim(deps, userId, messageId, error, clock());
  }

  const claim = await withMessage(db, messageId, async (tx, campaign, message): Promise<Decision> => {
    const decision = await decide(tx, campaign, message, deps.policy(), clock());
    if ("ready" in decision) {
      const now = clock();
      await tx.update(messages).set({ status: "sending", claimedAt: now, attempts: message.attempts + 1, failureCode: null, updatedAt: now }).where(eq(messages.id, message.id));
      return { ready: { ...decision.ready, message: { ...message, attempts: message.attempts + 1, claimedAt: now } } };
    }
    return decision;
  });
  if (!claim) return "nothing_due";
  if ("done" in claim) return claim.done;

  // The claim is committed. From here on a crash leaves "sending", which the
  // sync job turns into "outcome unknown" and never sends again.
  const { message, payload } = claim.ready;
  let outcome: SendOutcome;
  try {
    outcome = await mailbox.send({
      messageId: message.id, from: { address: payload.sender, name: payload.senderName }, to: message.recipient,
      subject: message.subject, text: message.body, date: message.claimedAt ?? clock(), thread,
    });
  } catch {
    outcome = { outcome: "unknown", reason: "connection_lost" };
  }
  if (outcome.outcome === "reconnect") {
    await (deservesNewToken(message, outcome.reason) ? mail.expireToken(userId) : mail.markReconnect(userId));
  }
  return record(db, message, outcome, clock());
}

/** One 401 can be a spent token. A second in a row means Google no longer trusts this connection. */
const deservesNewToken = (claimed: Message, reason: "unauthorized" | "permission") => reason === "unauthorized" && claimed.failureCode !== "unauthorized";

async function beforeClaim(deps: SendDeps, userId: string, messageId: string, error: MailUnavailableError, now: Date): Promise<SendResult> {
  const result = await withMessage(deps.db, messageId, async (tx, campaign, message): Promise<SendResult> => {
    if (message.status !== "queued") return "nothing_due";
    if (error.reason === "temporary" || error.reason === "token_rejected") {
      return reschedule(tx, campaign, message, message.attempts + 1, error.retryAfterMs, "google_unavailable", now);
    }
    await pauseCampaign(tx, campaign, error.reason === "reconnect" ? "gmail_reconnect" : "gmail_disconnected", now);
    return "paused";
  });
  if (error.reason === "token_rejected") await deps.mail.expireToken(userId);
  // Without this the page would call the account connected and offer no way to reconnect it.
  if (error.reason === "reconnect") await deps.mail.markReconnect(userId);
  return result ?? "nothing_due";
}

async function record(db: Database, claimed: Message, outcome: SendOutcome, now: Date): Promise<SendResult> {
  const result = await withMessage(db, claimed.id, async (tx, campaign, message): Promise<SendResult> => {
    // Only this claim may be settled. The sync job may already have found the
    // email in the Sent folder, or marked a very slow call as unknown.
    if (message.claimedAt?.getTime() !== claimed.claimedAt?.getTime() || (message.status !== "sending" && message.status !== "outcome_unknown")) {
      return message.status === "sent" ? "sent" : "unknown";
    }
    const log = (type: string, outcomeLabel: string, metadata: Record<string, unknown> = {}) => audit(tx, {
      userId: campaign.userId, workflowId: campaign.workflowId, type, outcome: outcomeLabel, metadata: { messageId: message.id, ...metadata },
    });
    switch (outcome.outcome) {
      case "sent":
        await markSent(tx, campaign, message, outcome, now);
        return "sent";
      case "unknown":
        await tx.update(messages).set({ status: "outcome_unknown", failureCode: outcome.reason, updatedAt: now }).where(eq(messages.id, message.id));
        await log("message.unknown", "unknown", { reason: outcome.reason });
        await completeIfDone(tx, campaign.id, now);
        return "unknown";
      case "retry":
        return reschedule(tx, campaign, message, message.attempts, outcome.retryAfterMs, outcome.reason, now);
      case "reconnect":
        if (deservesNewToken(claimed, outcome.reason)) return reschedule(tx, campaign, message, message.attempts, undefined, "unauthorized", now);
        await tx.update(messages).set({ status: "queued", claimedAt: null, failureCode: outcome.reason, updatedAt: now }).where(eq(messages.id, message.id));
        await pauseCampaign(tx, campaign, outcome.reason === "permission" ? "gmail_permission" : "gmail_reconnect", now);
        return "paused";
      case "rejected":
        await tx.update(messages).set({ status: "failed", claimedAt: null, failureCode: outcome.reason, updatedAt: now }).where(eq(messages.id, message.id));
        await stopQueued(tx, { campaignId: campaign.id, contactId: message.contactId }, "earlier_not_sent", now);
        await log("message.failed", "failure", { reason: outcome.reason });
        await completeIfDone(tx, campaign.id, now);
        return "failed";
    }
  });
  return result ?? "unknown";
}

/** Records a confirmed send and sets the date of the next follow-up, if one is still planned. */
export async function markSent(tx: Transaction, campaign: Campaign, message: Message, ids: { providerMessageId: string; providerThreadId: string }, now: Date) {
  const sentAt = message.claimedAt ?? now;
  await tx.update(messages).set({
    status: "sent", sentAt, providerMessageId: ids.providerMessageId, providerThreadId: ids.providerThreadId, failureCode: null, updatedAt: now,
  }).where(eq(messages.id, message.id));
  const settings = planSettings(campaign, campaign.senderEmail ?? "", "");
  const delay = settings.config.steps[message.sequence]?.delayDays;
  if (delay) {
    await tx.update(messages).set({ scheduledAt: followUpTime(sentAt, delay), updatedAt: now }).where(and(
      eq(messages.campaignId, campaign.id), eq(messages.contactId, message.contactId), eq(messages.sequence, message.sequence + 1), eq(messages.status, "queued"),
    ));
  }
  await audit(tx, { userId: campaign.userId, workflowId: campaign.workflowId, type: "message.sent", metadata: { messageId: message.id, sequence: message.sequence } });
  await completeIfDone(tx, campaign.id, now);
}
