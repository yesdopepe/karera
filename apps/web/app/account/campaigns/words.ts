import type { Tone } from "@/app/ui";
import type { CampaignStopReason, MessageStopReason, RecipientBlocker } from "@/server/campaigns/contract";

import type { Campaign, CampaignSummary, Email } from "./api";

export const plural = (count: number, one: string, many = one + "s") => `${count} ${count === 1 ? one : many}`;

export function campaignStatus(status: Campaign["status"]): { label: string; tone: Tone } {
  switch (status) {
    case "active": return { label: "Running", tone: "info" };
    case "paused": return { label: "Paused", tone: "warning" };
    case "completed": return { label: "Finished", tone: "success" };
    case "cancelled": return { label: "Cancelled", tone: "neutral" };
    case "failed": return { label: "Stopped", tone: "danger" };
    default: return { label: "Draft", tone: "neutral" };
  }
}

const campaignReasons: Record<CampaignStopReason, string> = {
  user: "You paused this campaign. Nothing is sent until you continue.",
  gmail_reconnect: "Google no longer lets Karera use your Gmail. Reconnect it, then continue.",
  gmail_disconnected: "Gmail is not connected. Connect the same account, then continue.",
  gmail_changed: "A different Gmail account is connected now. Connect the one you approved, then continue.",
  gmail_permission: "Google refused because Karera is missing a Gmail permission. Reconnect Gmail and leave both boxes ticked, then continue.",
  gmail_refused: "Google refused to take the next email several times. It was not sent. Check your Gmail account, then continue.",
  approval_changed: "The emails no longer matched what you approved, so Karera stopped. Start again from a new draft.",
  approval_expired: "Your approval ran out before every email was sent. Start again from a new draft.",
  workflow_cancelled: "This campaign was cancelled from another page.",
};

export function campaignReason(campaign: Pick<Campaign, "status" | "stopReason">): string | null {
  if (campaign.status === "cancelled" && campaign.stopReason === "user") return "You cancelled this campaign. Emails that were already sent stay sent.";
  return campaignReasons[campaign.stopReason as CampaignStopReason] ?? null;
}

const emailReasons: Record<MessageStopReason, string> = {
  reply: "They replied, so this follow-up was cancelled.",
  bounce: "An earlier email came back, so this one was cancelled.",
  opted_out: "They do not want more email, so this one was cancelled.",
  suppressed: "This address is on your do-not-contact list.",
  not_verified: "The address was no longer confirmed as working.",
  recipient_changed: "The contact’s address changed after you approved.",
  not_allowed: "This copy of Karera may only send to its test addresses.",
  already_contacted: "You already sent this person a first email.",
  invalid_address: "The address is not in a form Karera can send to.",
  earlier_not_sent: "The email before it was not sent.",
  earlier_unconfirmed: "Nobody could confirm that the email before it was sent.",
  conversation_missing: "Karera could not find the earlier email in Gmail, so a follow-up would have started a new conversation.",
  user: "You cancelled it.",
  campaign_stopped: "The campaign stopped before its turn.",
  workflow_cancelled: "The campaign was cancelled from another page.",
};

export const blockerText: Record<RecipientBlocker, string> = {
  not_verified: "This address is not confirmed as working. Check it again in Companies, or remove this email.",
  recipient_changed: "The contact’s address no longer matches this email. Write a new draft for the new address, or remove this email.",
  suppressed: "This address is on your do-not-contact list because an email came back or they asked for no more. Remove this email.",
  already_contacted: "You already sent this person a first email. Remove this one.",
  not_allowed: "This copy of Karera may only send to its test addresses, and this is not one of them.",
  invalid_address: "This address is not in a form Karera can send to. Remove this email.",
  own_address: "This is the Gmail address you send from. Remove this email.",
};

export function emailStatus(email: Pick<Email, "status" | "repliedAt" | "bouncedAt">): { label: string; tone: Tone } {
  if (email.bouncedAt) return { label: "Came back", tone: "danger" };
  if (email.repliedAt) return { label: "Replied", tone: "success" };
  switch (email.status) {
    case "queued": return { label: "Waiting", tone: "info" };
    case "sending": return { label: "Sending now", tone: "info" };
    case "sent": return { label: "Sent", tone: "success" };
    case "outcome_unknown": return { label: "Not confirmed", tone: "warning" };
    case "failed": return { label: "Not sent", tone: "danger" };
    case "skipped": return { label: "Not sent", tone: "warning" };
    case "cancelled": return { label: "Cancelled", tone: "neutral" };
    default: return { label: "Not sent yet", tone: "neutral" };
  }
}

export function emailNote(email: Pick<Email, "status" | "stopReason" | "failureCode" | "repliedAt" | "bouncedAt">): string | null {
  if (email.bouncedAt) return "Their mail server returned this email. Karera will not write to this address again.";
  if (email.repliedAt) return "Read the reply in Gmail. If they asked you to stop, choose “Do not contact again”.";
  if (email.status === "failed") return email.failureCode === "not_sent" ? "You told Karera that this was not sent." : "Google did not accept this email. It was not sent.";
  if (email.status === "queued" && email.failureCode) return "Google did not take it yet, so it was not sent. Karera will try again.";
  if (email.status === "skipped" || email.status === "cancelled") return emailReasons[email.stopReason as MessageStopReason] ?? null;
  return null;
}

/** What one approval covers, for the button and the last question. */
export const approvedCount = (people: number, followUps: number) =>
  plural(people, "email") + (followUps ? ` and ${plural(followUps, "follow-up")}` : "");

/** One line for the list: what has left, what is waiting, what needs a look. */
export function progress(campaign: CampaignSummary): string {
  if (campaign.status === "draft" || campaign.status === "waiting_approval") return `${plural(campaign.people, "person", "people")} · Nothing sent`;
  return [
    plural(campaign.people, "person", "people"), `${campaign.sent} sent`,
    campaign.waiting ? `${campaign.waiting} waiting` : null, campaign.notSent ? `${campaign.notSent} not sent` : null, campaign.replied ? `${campaign.replied} replied` : null,
    campaign.bounced ? `${campaign.bounced} came back` : null, campaign.unknown ? `${campaign.unknown} not confirmed` : null,
  ].filter(Boolean).join(" · ");
}

/** Only links a browser can open safely. Addresses come from the web and from contact providers. */
export function safeLink(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Splits an email so each sentence with a source can be marked. Overlapping claims keep the first. */
export function markClaims(body: string, claims: readonly string[]): { text: string; claim: number | null }[] {
  const found = claims.flatMap((claim, index) => {
    const start = claim ? body.indexOf(claim) : -1;
    return start < 0 ? [] : [{ start, end: start + claim.length, index }];
  }).sort((a, b) => a.start - b.start || b.end - a.end);
  const parts: { text: string; claim: number | null }[] = [];
  let at = 0;
  for (const { start, end, index } of found) {
    if (start < at) continue;
    if (start > at) parts.push({ text: body.slice(at, start), claim: null });
    parts.push({ text: body.slice(start, end), claim: index });
    at = end;
  }
  if (at < body.length) parts.push({ text: body.slice(at), claim: null });
  return parts;
}
