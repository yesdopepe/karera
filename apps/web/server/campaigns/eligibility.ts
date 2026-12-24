import { and, asc, count, desc, eq, gt, inArray, isNotNull, ne, sql } from "drizzle-orm";

import { campaigns, contacts, contactVerifications, messages, suppressions } from "../db/schema";
import { mailboxSchema } from "../mail/rules";
import type { RecipientBlocker } from "./contract";
import type { Reader } from "./state";

const dayMs = 86_400_000;

export type DeliveryPolicy = { mode: "allowlist" | "live"; allowed: ReadonlySet<string> };

/** Anything but the exact word "live" keeps delivery limited to the listed test addresses. */
export function deliveryPolicy(env: Record<string, string | undefined> = process.env): DeliveryPolicy {
  return {
    mode: env.KARERA_DELIVERY_MODE?.trim() === "live" ? "live" : "allowlist",
    allowed: new Set((env.DEMO_ALLOWED_RECIPIENTS ?? "").split(/[,\s]+/).map((value) => value.trim().toLowerCase()).filter(Boolean)),
  };
}

/** An address the owner of this server listed for tests. Counts only while delivery is limited to that list. */
export function testAddress(value: string, policy = deliveryPolicy()): string | null {
  const address = value.trim().toLowerCase();
  return policy.mode === "allowlist" && policy.allowed.has(address) && mailboxSchema.safeParse(address).success ? address : null;
}

export async function latestVerification(db: Reader, contactId: string) {
  const [latest] = await db.select().from(contactVerifications).where(eq(contactVerifications.contactId, contactId))
    .orderBy(desc(contactVerifications.checkedAt), desc(contactVerifications.createdAt)).limit(1);
  return latest;
}

export async function isSuppressed(db: Reader, userId: string, email: string) {
  const [row] = await db.select({ id: suppressions.id }).from(suppressions)
    .where(and(eq(suppressions.userId, userId), eq(suppressions.email, email.toLowerCase()))).limit(1);
  return Boolean(row);
}

/** Everything that forbids emailing this person now. Used by the preview, the approval and every send. */
export async function recipientBlocker(db: Reader, input: {
  userId: string; contactId: string; recipient: string; sender: string | null; policy: DeliveryPolicy;
  /** Set for a first email: the draft or message asking to be the one first email. */
  firstMessageId?: string;
}): Promise<RecipientBlocker | null> {
  const recipient = input.recipient.toLowerCase();
  const [contact] = await db.select({ email: contacts.email }).from(contacts)
    .where(and(eq(contacts.id, input.contactId), eq(contacts.userId, input.userId)));
  if (!contact?.email || contact.email.toLowerCase() !== recipient) return "recipient_changed";
  if (!mailboxSchema.safeParse(recipient).success) return "invalid_address";
  if (await isSuppressed(db, input.userId, recipient)) return "suppressed";
  if (input.sender && input.sender.toLowerCase() === recipient) return "own_address";
  if (input.firstMessageId) {
    // The same person can appear as two contacts, so compare the address too.
    const [earlier] = await db.select({ id: messages.id }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
      .where(and(
        eq(campaigns.userId, input.userId), eq(messages.kind, "initial"), ne(messages.id, input.firstMessageId),
        inArray(messages.status, ["sending", "sent", "outcome_unknown"]), eq(sql`lower(${messages.recipient})`, recipient),
      )).limit(1);
    if (earlier) return "already_contacted";
  }
  if ((await latestVerification(db, input.contactId))?.status !== "verified") return "not_verified";
  if (input.policy.mode === "allowlist" && !input.policy.allowed.has(recipient)) return "not_allowed";
  return null;
}

/** When the next email may leave, counting every campaign of this user over the last 24 hours. */
export async function nextFreeSlot(db: Reader, userId: string, limit: number, now: Date): Promise<Date | null> {
  const window = and(eq(campaigns.userId, userId), isNotNull(messages.claimedAt), gt(messages.claimedAt, new Date(now.getTime() - dayMs)));
  const [used] = await db.select({ value: count() }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId)).where(window);
  const total = used?.value ?? 0;
  if (total < limit) return null;
  const [oldest] = await db.select({ claimedAt: messages.claimedAt }).from(messages).innerJoin(campaigns, eq(campaigns.id, messages.campaignId))
    .where(window).orderBy(asc(messages.claimedAt)).offset(total - limit).limit(1);
  return new Date((oldest?.claimedAt ?? now).getTime() + dayMs + 1_000);
}
