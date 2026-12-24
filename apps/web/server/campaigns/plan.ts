import type { FollowUpConfig } from "./contract";
import { optOutFor } from "./contract";
import { hashPayload } from "../security/payload-hash";

const dayMs = 86_400_000;
const spacingMs = 60_000;

export type PlannedEmail = {
  contactId: string; recipient: string; sequence: number; subject: string; body: string;
  /** Days after the previous email to this person. Zero for the first one. */
  delayDays: number;
};

/** Exactly what one approval covers. Changing any of it needs a new approval. */
export type CampaignPayload = {
  kind: "outreach.campaign/v1";
  campaignId: string;
  sender: string;
  senderName: string;
  dailyLimit: number;
  startAt: string | null;
  emails: PlannedEmail[];
};

export type PlanSettings = {
  campaignId: string; sender: string; senderName: string; dailyLimit: number; followUpEnabled: boolean; config: FollowUpConfig;
};

export function withOptOut(body: string) {
  const text = body.replace(/\r\n?/g, "\n").trimEnd();
  const line = optOutFor(text);
  return text.includes(line) ? text : text + "\n\n" + line;
}

const replySubject = (subject: string) => (/^re:/i.test(subject) ? subject : "Re: " + subject).slice(0, 200);

function payload(settings: PlanSettings, emails: PlannedEmail[]): CampaignPayload {
  return {
    kind: "outreach.campaign/v1", campaignId: settings.campaignId, sender: settings.sender, senderName: settings.senderName,
    dailyLimit: settings.dailyLimit, startAt: settings.config.startAt,
    emails: [...emails].sort((a, b) => a.contactId.localeCompare(b.contactId, "en") || a.sequence - b.sequence),
  };
}

/** The emails a draft would send, with the final text a recipient would read. */
export function planCampaign(settings: PlanSettings, drafts: { contactId: string; recipient: string; name: string; subject: string; body: string }[]) {
  const steps = settings.followUpEnabled ? settings.config.steps : [];
  return payload(settings, drafts.flatMap((draft) => [
    { contactId: draft.contactId, recipient: draft.recipient, sequence: 0, subject: draft.subject, body: withOptOut(draft.body), delayDays: 0 },
    ...steps.map((step, index) => ({
      contactId: draft.contactId, recipient: draft.recipient, sequence: index + 1, subject: replySubject(draft.subject),
      body: withOptOut(step.body.replaceAll("{name}", () => draft.name)), delayDays: step.delayDays,
    })),
  ]));
}

/** Rebuilds the approved payload from the rows about to be sent. */
export function payloadFromRows(settings: PlanSettings, rows: { contactId: string; recipient: string; sequence: number; subject: string; body: string }[]) {
  return payload(settings, rows.map(({ contactId, recipient, sequence, subject, body }) => ({
    contactId, recipient, sequence, subject, body, delayDays: sequence === 0 ? 0 : settings.config.steps[sequence - 1]?.delayDays ?? -1,
  })));
}

export const campaignHash = (value: CampaignPayload) => hashPayload(value);

/** First emails leave one minute apart, and no more than the daily limit in any 24 hours. */
export function firstEmailTime(index: number, dailyLimit: number, start: Date) {
  return new Date(start.getTime() + Math.floor(index / dailyLimit) * dayMs + (index % dailyLimit) * spacingMs);
}

export const followUpTime = (previous: Date, delayDays: number) => new Date(previous.getTime() + delayDays * dayMs);

/** Long enough for every email at the chosen pace, plus a month of pauses. */
export function approvalExpiry(plan: CampaignPayload, start: Date) {
  const longestWait = Math.max(0, ...plan.emails.filter(({ sequence }) => sequence === 0).map((first) =>
    plan.emails.filter(({ contactId }) => contactId === first.contactId).reduce((sum, { delayDays }) => sum + delayDays, 0)));
  return new Date(start.getTime() + (Math.ceil(plan.emails.length / plan.dailyLimit) + longestWait + 30) * dayMs);
}
