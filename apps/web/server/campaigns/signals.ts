import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { campaigns, messages } from "../db/schema";
import type { MailHeaders } from "../mail/provider";
import { suppressAddress } from "./lifecycle";
import { audit, completeIfDone, lockUserCampaigns, stopQueued, type Transaction } from "./state";

export type Signal = { kind: "reply" | "bounce" | "opt_out"; at: Date | null };

const optOutSubject = /\b(?:unsubscribe|opt[ -]?out|no thanks|remove me|stop (?:emailing|writing|contacting)|hay[ıi]r,? te[şs]ekk[üu]rler)\b/i;
const bounceSender = /^(?:mailer-daemon|postmaster)$/i;

export function addressOf(from: string) {
  const inside = from.match(/<([^<>\s]+@[^<>\s]+)>\s*$/)?.[1] ?? from.trim();
  return inside.toLowerCase();
}

/** Karera reads headers only, so an opt-out inside the text shows up as a reply. */
export function classifyHeader(header: MailHeaders, people: { sender: string; recipient: string }): Signal | null {
  if (header.labels.includes("SENT") || header.labels.includes("DRAFT")) return null;
  const from = addressOf(header.from);
  if (from === people.sender.toLowerCase()) return null;
  const recipient = people.recipient.toLowerCase();
  if (bounceSender.test(from.split("@")[0] ?? "") || header.failedRecipients.length) {
    // "Still trying" notices are not a failure yet.
    if (/\bdelay/i.test(header.subject)) return null;
    if (header.failedRecipients.length && !header.failedRecipients.includes(recipient)) return null;
    return { kind: "bounce", at: header.receivedAt };
  }
  return { kind: optOutSubject.test(header.subject) ? "opt_out" : "reply", at: header.receivedAt };
}

/** The first event in a conversation decides. A bounce wins, because the address does not work. */
export function readSignal(headers: MailHeaders[], people: { sender: string; recipient: string }): Signal | null {
  const signals = headers.flatMap((header) => classifyHeader(header, people) ?? []);
  return signals.find(({ kind }) => kind === "bounce") ?? signals.find(({ kind }) => kind === "opt_out") ?? signals[0] ?? null;
}

/** Records a reply, bounce or opt-out and cancels every waiting follow-up to that person. */
export async function applySignal(tx: Transaction, input: { userId: string; recipient: string; signal: Signal; now: Date }) {
  await lockUserCampaigns(tx, input.userId);
  const recipient = input.recipient.toLowerCase();
  const { signal, now } = input;
  const [latest] = await tx.select({ message: messages, campaign: campaigns }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(and(
      eq(campaigns.userId, input.userId), eq(sql`lower(${messages.recipient})`, recipient),
      inArray(messages.status, ["sent", "sending", "outcome_unknown"]), isNull(messages.repliedAt), isNull(messages.bouncedAt),
    )).orderBy(desc(messages.claimedAt), desc(messages.sequence)).limit(1);
  if (!latest) return false;
  const { message, campaign } = latest;
  if (signal.kind === "reply") {
    // A conversation is read again for every new email in it. The same answer counts once.
    const [known] = await tx.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.campaignId, campaign.id), eq(messages.contactId, message.contactId), isNotNull(messages.repliedAt))).limit(1);
    if (known) return false;
  }
  const at = signal.at ?? now;
  await tx.update(messages).set(signal.kind === "bounce" ? { bouncedAt: at, updatedAt: now } : { repliedAt: at, updatedAt: now }).where(eq(messages.id, message.id));
  const cancelled = await stopQueued(tx, { campaignId: campaign.id, contactId: message.contactId },
    signal.kind === "opt_out" ? "opted_out" : signal.kind, now);
  if (signal.kind !== "reply") await suppressAddress(tx, input.userId, recipient, signal.kind, now);
  await audit(tx, {
    userId: input.userId, workflowId: campaign.workflowId, type: "message." + signal.kind, metadata: { messageId: message.id, followUpsCancelled: cancelled },
  });
  await completeIfDone(tx, campaign.id, now);
  return true;
}
