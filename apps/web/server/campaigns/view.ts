import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import {
  approvals, campaigns, companies, contacts, contactVerifications, evidenceChunks, messageClaims, messages, portfolioRecords, sourceSnapshots, suppressions,
} from "../db/schema";
import type { GmailStatus } from "../mail/connection";
import { readFollowUpConfig, type RecipientBlocker } from "./contract";
import { CampaignError, isDraft, planDraft, type Actor } from "./drafts";
import { deliveryPolicy, recipientBlocker, type DeliveryPolicy } from "./eligibility";
import { campaignHash, firstEmailTime, followUpTime } from "./plan";

export async function listCampaigns(db: Database, userId: string) {
  const rows = await db.select().from(campaigns).where(eq(campaigns.userId, userId)).orderBy(desc(campaigns.updatedAt), desc(campaigns.id)).limit(100);
  if (!rows.length) return [];
  const counts = await db.select({
    campaignId: messages.campaignId,
    people: sql<number>`count(distinct ${messages.contactId})::int`,
    sent: sql<number>`count(*) filter (where ${messages.status} = 'sent')::int`,
    waiting: sql<number>`count(*) filter (where ${messages.status} in ('queued', 'sending'))::int`,
    unknown: sql<number>`count(*) filter (where ${messages.status} = 'outcome_unknown')::int`,
    notSent: sql<number>`count(*) filter (where ${messages.status} in ('failed', 'skipped'))::int`,
    replied: sql<number>`count(distinct ${messages.contactId}) filter (where ${messages.repliedAt} is not null)::int`,
    bounced: sql<number>`count(${messages.bouncedAt})::int`,
    nextAt: sql<string | null>`min(${messages.scheduledAt}) filter (where ${messages.status} = 'queued')`,
    firstRecipient: sql<string | null>`(array_agg(${contacts.name} order by ${messages.createdAt}, ${messages.id}))[1]`,
  }).from(messages).innerJoin(contacts, eq(contacts.id, messages.contactId))
    .where(inArray(messages.campaignId, rows.map(({ id }) => id))).groupBy(messages.campaignId);
  const byId = new Map(counts.map((row) => [row.campaignId, row]));
  return rows.flatMap((row) => {
    const found = byId.get(row.id);
    // Plans saved before campaigns could send have no emails, so there is nothing to open.
    if (!found) return [];
    return [{
      id: row.id, name: row.name, status: row.status, stopReason: row.stopReason, updatedAt: row.updatedAt,
      people: found.people, sent: found.sent, waiting: found.waiting, unknown: found.unknown, notSent: found.notSent,
      replied: found.replied, bounced: found.bounced, firstRecipient: found.firstRecipient,
      nextAt: row.status === "active" && found.nextAt ? new Date(found.nextAt) : null,
    }];
  });
}
export type CampaignSummary = Awaited<ReturnType<typeof listCampaigns>>[number];

async function evidenceFor(db: Database, messageIds: string[]) {
  if (!messageIds.length) return [];
  return db.select({
    messageId: messageClaims.messageId, claim: messageClaims.claimText, quote: evidenceChunks.text,
    sourceUrl: sourceSnapshots.url, sourceTitle: sourceSnapshots.title, fetchedAt: sourceSnapshots.fetchedAt,
    portfolioTitle: portfolioRecords.title, portfolioText: portfolioRecords.description, portfolioUrl: portfolioRecords.url,
  }).from(messageClaims).leftJoin(evidenceChunks, eq(evidenceChunks.id, messageClaims.evidenceChunkId))
    .leftJoin(sourceSnapshots, eq(sourceSnapshots.id, evidenceChunks.sourceSnapshotId))
    .leftJoin(portfolioRecords, eq(portfolioRecords.id, messageClaims.portfolioRecordId))
    .where(inArray(messageClaims.messageId, messageIds)).orderBy(asc(messageClaims.createdAt), asc(messageClaims.id));
}

type EmailView = {
  id: string | null; sequence: number; subject: string; body: string; status: typeof messages.$inferSelect["status"];
  /** A date once one is known, otherwise an estimate that depends on the email before it. */
  plannedAt: Date | null; estimated: boolean; delayDays: number;
  sentAt: Date | null; repliedAt: Date | null; bouncedAt: Date | null; stopReason: string | null; failureCode: string | null;
};

/** Everything the campaign page shows. For a draft, the emails are exactly what approval would send. */
export async function readCampaign(db: Database, actor: Actor, campaignId: string, gmail: GmailStatus, policy: DeliveryPolicy = deliveryPolicy(), now = new Date()) {
  const [campaign] = await db.select().from(campaigns).where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, actor.userId)));
  if (!campaign) throw new CampaignError("NOT_FOUND", "Campaign not found.");
  const config = readFollowUpConfig(campaign.followUpConfig);
  const rows = await db.select({ message: messages, contact: contacts, company: companies.name }).from(messages)
    .innerJoin(contacts, eq(contacts.id, messages.contactId)).innerJoin(companies, eq(companies.id, contacts.companyId))
    .where(eq(messages.campaignId, campaign.id)).orderBy(asc(messages.createdAt), asc(messages.id));
  const firsts = rows.filter(({ message }) => message.sequence === 0);
  const contactIds = firsts.map(({ contact }) => contact.id);
  const checks = contactIds.length ? await db.selectDistinctOn([contactVerifications.contactId]).from(contactVerifications)
    .where(inArray(contactVerifications.contactId, contactIds))
    .orderBy(contactVerifications.contactId, desc(contactVerifications.checkedAt), desc(contactVerifications.createdAt)) : [];
  const claims = await evidenceFor(db, firsts.map(({ message }) => message.id));
  const blocked = new Set((firsts.length ? await db.select({ email: suppressions.email }).from(suppressions).where(and(
    eq(suppressions.userId, actor.userId), inArray(suppressions.email, firsts.map(({ message }) => message.recipient.toLowerCase())),
  )) : []).map(({ email }) => email));

  const draft = isDraft(campaign);
  const sender = draft ? (gmail.state === "connected" ? gmail.email : null) : campaign.senderEmail;
  const plan = draft ? planDraft(campaign, sender ?? "", actor.userName, firsts) : null;
  const start = config.startAt && Date.parse(config.startAt) > now.getTime() ? new Date(config.startAt) : now;
  const people = [];
  for (const [index, { message, contact, company }] of firsts.entries()) {
    const check = checks.find(({ contactId }) => contactId === contact.id);
    const blocker: RecipientBlocker | null = draft ? await recipientBlocker(db, {
      userId: actor.userId, contactId: contact.id, recipient: message.recipient, sender, policy, firstMessageId: message.id,
    }) : null;
    people.push({
      contactId: contact.id, messageId: message.id, name: contact.name, title: contact.title, company, email: message.recipient,
      foundAt: contact.sourceUrl ?? contact.profileUrl, foundBy: contact.discoverySource,
      check: check ? { status: check.status, provider: check.provider, confidence: check.confidence === null ? null : Number(check.confidence), checkedAt: check.checkedAt } : null,
      blocker, suppressed: blocked.has(message.recipient.toLowerCase()),
      draft: draft ? { subject: message.subject, body: message.body } : null,
      emails: plan
        ? plannedEmails(plan.emails.filter(({ contactId }) => contactId === contact.id), message.id, firstEmailTime(index, campaign.dailyLimit, start))
        : storedEmails(rows.filter((row) => row.message.contactId === contact.id).map((row) => row.message), config.steps),
      evidence: claims.filter(({ messageId }) => messageId === message.id).map(({ messageId: _messageId, ...claim }) => claim),
    });
  }
  const [approval] = campaign.approvalId ? await db.select({ decidedAt: approvals.decidedAt, expiresAt: approvals.expiresAt }).from(approvals).where(eq(approvals.id, campaign.approvalId)) : [];
  return {
    id: campaign.id, name: campaign.name, status: campaign.status, stopReason: campaign.stopReason, editable: draft,
    dailyLimit: campaign.dailyLimit, followUpEnabled: campaign.followUpEnabled, steps: config.steps, startAt: config.startAt,
    sender, senderName: actor.userName, approvedAt: approval?.decidedAt ?? null, updatedAt: campaign.updatedAt, people,
    /** Approving sends this back, which proves which version was on screen. */
    hash: plan && sender && people.length ? campaignHash(plan) : null,
    delivery: policy.mode,
  };
}
export type CampaignView = Awaited<ReturnType<typeof readCampaign>>;

function plannedEmails(emails: { sequence: number; subject: string; body: string; delayDays: number }[], messageId: string, first: Date): EmailView[] {
  let at = first;
  return [...emails].sort((a, b) => a.sequence - b.sequence).map((email) => {
    if (email.sequence > 0) at = followUpTime(at, email.delayDays);
    return {
      id: email.sequence === 0 ? messageId : null, sequence: email.sequence, subject: email.subject, body: email.body, delayDays: email.delayDays, status: "draft",
      plannedAt: at, estimated: true, sentAt: null, repliedAt: null, bouncedAt: null, stopReason: null, failureCode: null,
    };
  });
}

function storedEmails(rows: (typeof messages.$inferSelect)[], steps: { delayDays: number }[]): EmailView[] {
  let previous: Date | null = null;
  return [...rows].sort((a, b) => a.sequence - b.sequence).map((row) => {
    const delayDays = row.sequence === 0 ? 0 : steps[row.sequence - 1]?.delayDays ?? 0;
    const estimate: Date | null = row.status === "queued" && !row.scheduledAt && previous ? followUpTime(previous, delayDays) : null;
    const plannedAt: Date | null = row.status === "queued" ? row.scheduledAt ?? estimate : null;
    previous = row.sentAt ?? plannedAt;
    return {
      id: row.id, sequence: row.sequence, subject: row.subject, body: row.body, status: row.status, delayDays, plannedAt, estimated: Boolean(estimate),
      sentAt: row.sentAt, repliedAt: row.repliedAt, bouncedAt: row.bouncedAt, stopReason: row.stopReason, failureCode: row.failureCode,
    };
  });
}

