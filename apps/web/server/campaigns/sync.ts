import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";

import type { Database } from "../db/client";
import { campaigns, gmailConnections, messages } from "../db/schema";
import { MailUnavailableError, type Mailbox, type MailChange, type MailProvider } from "../mail/provider";
import { logger } from "../observability/logger";
import { markSent } from "./send";
import { addressOf, applySignal, classifyHeader, readSignal } from "./signals";
import { audit, completeIfDone, lockUserCampaigns, pauseActiveCampaigns, stopQueued } from "./state";

const minuteMs = 60_000;
const dayMs = 86_400_000;
/** Longer than the send job can run, so a live call is never mistaken for a crash. */
const stuckAfterMs = 5 * minuteMs;
/** How long Karera looks for an unconfirmed email in the Sent folder. */
const unknownWindowMs = dayMs;
const watchDays = 30;
/** Google's clock and ours can differ a little. */
const clockSlackMs = 10 * minuteMs;
const usersAtOnce = 4;
const dueBatch = 200;

export type SyncDeps = { db: Database; mail: MailProvider; enqueueSend: (messageId: string) => Promise<unknown>; now?: () => Date };
export type SyncReport = { interrupted: number; users: number; usersFailed: number; replies: number; bounces: number; confirmed: number; queued: number };

/** A worker died, or lost its database, between the claim and the result. */
async function markInterrupted(db: Database, now: Date) {
  const stuck = await db.select({ id: messages.id, userId: campaigns.userId }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(and(eq(messages.status, "sending"), lte(messages.claimedAt, new Date(now.getTime() - stuckAfterMs))));
  for (const { id, userId } of stuck) {
    await db.transaction(async (tx) => {
      await lockUserCampaigns(tx, userId);
      const [message] = await tx.update(messages).set({ status: "outcome_unknown", failureCode: "interrupted", updatedAt: now })
        .where(and(eq(messages.id, id), eq(messages.status, "sending"))).returning();
      if (!message) return;
      await audit(tx, { userId, workflowId: null, type: "message.unknown", outcome: "unknown", metadata: { messageId: id, reason: "interrupted" } });
      await completeIfDone(tx, message.campaignId, now);
    });
  }
  return stuck.length;
}

/** Follow-ups never build on an email nobody could confirm. */
async function giveUpOnUnconfirmed(db: Database, now: Date) {
  const old = await db.select({ message: messages, userId: campaigns.userId }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(and(eq(messages.status, "outcome_unknown"), inArray(campaigns.status, ["active", "paused"]), lte(messages.claimedAt, new Date(now.getTime() - unknownWindowMs))));
  for (const { message, userId } of old) {
    await db.transaction(async (tx) => {
      await lockUserCampaigns(tx, userId);
      const [current] = await tx.select({ status: messages.status }).from(messages).where(eq(messages.id, message.id));
      if (current?.status !== "outcome_unknown") return;
      if (await stopQueued(tx, { campaignId: message.campaignId, contactId: message.contactId }, "earlier_unconfirmed", now)) {
        await completeIfDone(tx, message.campaignId, now);
      }
    });
  }
}

async function watchedMessages(db: Database, userId: string, now: Date) {
  return db.select({
    id: messages.id, status: messages.status, threadId: messages.providerThreadId, recipient: messages.recipient, claimedAt: messages.claimedAt,
  }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId)).where(and(
    eq(campaigns.userId, userId), isNull(messages.repliedAt), isNull(messages.bouncedAt),
    or(
      and(eq(messages.status, "sent"), gt(messages.sentAt, new Date(now.getTime() - watchDays * dayMs))),
      and(inArray(messages.status, ["sending", "outcome_unknown"]), gt(messages.claimedAt, new Date(now.getTime() - watchDays * dayMs))),
    ),
  ));
}
type Watched = Awaited<ReturnType<typeof watchedMessages>>[number];

async function syncUser(deps: SyncDeps, userId: string, now: Date) {
  const { db } = deps;
  const found = { replies: 0, bounces: 0, confirmed: 0 };
  const watched = await watchedMessages(db, userId, now);
  if (!watched.length) return found;
  const mailbox = await deps.mail.open(userId);
  const [connection] = await db.select().from(gmailConnections).where(eq(gmailConnections.userId, userId));
  const recipientByThread = new Map(watched.flatMap(({ threadId, recipient }) => threadId ? [[threadId, recipient] as const] : []));

  const checkThread = async (threadId: string, recipient: string) => {
    const signal = readSignal(await mailbox.readThread(threadId), { sender: mailbox.address, recipient });
    if (!signal) return;
    if (await db.transaction((tx) => applySignal(tx, { userId, recipient, signal, now }))) found[signal.kind === "bounce" ? "bounces" : "replies"] += 1;
  };

  const history = connection?.historyId ? await mailbox.changesSince(connection.historyId) : null;
  let cursor: string;
  if (history) {
    cursor = history.cursor;
    const touched = new Set<string>();
    const elsewhere: MailChange[] = [];
    for (const change of history.changes) {
      if (change.labels.includes("DRAFT")) continue;
      if (recipientByThread.has(change.threadId) && !change.labels.includes("SENT")) touched.add(change.threadId);
      else elsewhere.push(change);
    }
    for (const threadId of touched) await checkThread(threadId, recipientByThread.get(threadId) ?? "");
    found.confirmed += await readElsewhere(db, mailbox, userId, watched, elsewhere, found, now);
  } else {
    // First run, or Gmail no longer has history that far back: read every watched conversation once.
    cursor = await mailbox.currentCursor();
    for (const [threadId, recipient] of recipientByThread) await checkThread(threadId, recipient);
  }
  // Saved last, so a failure above repeats this minute's work instead of losing it.
  await db.update(gmailConnections).set({ historyId: cursor, syncedAt: now, updatedAt: now })
    .where(and(eq(gmailConnections.userId, userId), eq(gmailConnections.email, mailbox.address)));
  return found;
}

/**
 * Mail outside the watched conversations. Bounces and some mail apps start a new
 * conversation, and an unconfirmed email of ours may turn up in Sent.
 */
async function readElsewhere(db: Database, mailbox: Mailbox, userId: string, watched: Watched[], changes: MailChange[], found: { replies: number; bounces: number }, now: Date) {
  const unconfirmed = new Set(watched.filter(({ status }) => status === "sending" || status === "outcome_unknown").map(({ id }) => id));
  const recipients = new Set(watched.map(({ recipient }) => recipient.toLowerCase()));
  const firstClaim = new Map<string, number>();
  for (const { recipient, claimedAt } of watched) {
    const key = recipient.toLowerCase();
    if (claimedAt) firstClaim.set(key, Math.min(claimedAt.getTime(), firstClaim.get(key) ?? Infinity));
  }
  let confirmed = 0;
  const relevant = changes.filter(({ labels }) => !labels.includes("SENT") || unconfirmed.size > 0);
  for (const change of relevant) {
    const header = await mailbox.readHeaders(change.messageId);
    if (!header) continue;
    if (header.labels.includes("SENT")) {
      const id = header.kareraId;
      if (id && unconfirmed.has(id) && await confirmSent(db, userId, id, header, now)) confirmed += 1;
      continue;
    }
    const recipient = recipients.has(addressOf(header.from)) ? addressOf(header.from) : header.failedRecipients.find((value) => recipients.has(value));
    const signal = recipient && classifyHeader(header, { sender: mailbox.address, recipient });
    if (!recipient || !signal) continue;
    // After a pause in syncing this can be mail they wrote before Karera wrote to them.
    if (signal.at && signal.at.getTime() < (firstClaim.get(recipient) ?? 0) - clockSlackMs) continue;
    if (await db.transaction((tx) => applySignal(tx, { userId, recipient, signal, now }))) found[signal.kind === "bounce" ? "bounces" : "replies"] += 1;
  }
  return confirmed;
}

/** The email is in the Sent folder under Karera's id, which is proof that it left. */
async function confirmSent(db: Database, userId: string, messageId: string, header: { id: string; threadId: string }, now: Date) {
  return db.transaction(async (tx) => {
    await lockUserCampaigns(tx, userId);
    const [row] = await tx.select({ message: messages, campaign: campaigns }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
      .where(and(eq(messages.id, messageId), eq(campaigns.userId, userId), inArray(messages.status, ["sending", "outcome_unknown"])));
    if (!row) return false;
    await markSent(tx, row.campaign, row.message, { providerMessageId: header.id, providerThreadId: header.threadId }, now);
    return true;
  });
}

async function usersToSync(db: Database, now: Date) {
  const rows = await db.selectDistinct({ userId: campaigns.userId, syncedAt: gmailConnections.syncedAt }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .innerJoin(gmailConnections, eq(gmailConnections.userId, campaigns.userId))
    .where(and(
      eq(gmailConnections.reconnectRequired, false), isNotNull(messages.claimedAt), gt(messages.claimedAt, new Date(now.getTime() - watchDays * dayMs)),
      isNull(messages.repliedAt), isNull(messages.bouncedAt), inArray(messages.status, ["sent", "sending", "outcome_unknown"]),
    ));
  // Taken from the end, so whoever waited longest goes first when time runs out.
  return rows.sort((a, b) => (b.syncedAt?.getTime() ?? 0) - (a.syncedAt?.getTime() ?? 0)).map(({ userId }) => userId);
}

/** Runs every minute: settle interrupted sends, read replies and bounces, then queue what is due. */
export async function syncCampaigns(deps: SyncDeps, signal?: AbortSignal): Promise<SyncReport> {
  const now = (deps.now ?? (() => new Date()))();
  const { db } = deps;
  const report: SyncReport = { interrupted: await markInterrupted(db, now), users: 0, usersFailed: 0, replies: 0, bounces: 0, confirmed: 0, queued: 0 };

  const waiting = await usersToSync(db, now);
  report.users = waiting.length;
  const work = async () => {
    for (let userId = waiting.pop(); userId && !signal?.aborted; userId = waiting.pop()) {
      try {
        const found = await syncUser(deps, userId, now);
        report.replies += found.replies;
        report.bounces += found.bounces;
        report.confirmed += found.confirmed;
      } catch (error) {
        // One person's mailbox must not hold up everyone else's.
        report.usersFailed += 1;
        if (error instanceof MailUnavailableError) await mailboxLost(deps, userId, error, now);
        else logger.error("campaign_sync_user_failed", { error });
      }
    }
  };
  await Promise.all(Array.from({ length: usersAtOnce }, work));
  await giveUpOnUnconfirmed(db, now);

  // Last, so a reply found above cancels its follow-up before that is queued.
  const due = await db.select({ id: messages.id }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(and(eq(messages.status, "queued"), lte(messages.scheduledAt, now), eq(campaigns.status, "active")))
    .orderBy(asc(messages.scheduledAt), asc(messages.id)).limit(dueBatch);
  for (const { id } of due) if (await deps.enqueueSend(id)) report.queued += 1;
  return report;
}

async function mailboxLost(deps: SyncDeps, userId: string, error: MailUnavailableError, now: Date) {
  if (error.reason === "token_rejected") return deps.mail.expireToken(userId);
  if (error.reason !== "reconnect") return;
  await deps.mail.markReconnect(userId);
  // Replies can no longer be seen, so follow-ups must wait.
  await deps.db.transaction(async (tx) => {
    await lockUserCampaigns(tx, userId);
    await pauseActiveCampaigns(tx, userId, "gmail_reconnect", now);
  });
}
