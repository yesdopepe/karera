import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { contacts, contactVerifications, messages, suppressions } from "../db/schema";
import { rankContact, type Verification } from "./contact-rank";
import type { Transaction } from "./evidence-store";
import { HunterError, verificationStatus, type Hunter } from "./hunter";
import type { FoundContact } from "./official-contacts";

const retentionMs = 90 * 86_400_000;
type Reader = Pick<Database, "select">;

export type ContactView = {
  id: string; name: string; title: string | null; email: string; source: string; sourceUrl: string | null;
  verification: Verification; verifiedBy: string | null; checkedAt: string | null; confidence: number | null;
  blocked: boolean; reason: string;
};

async function latestVerifications(db: Reader, contactIds: string[]) {
  const latest = new Map<string, typeof contactVerifications.$inferSelect>();
  if (!contactIds.length) return latest;
  const rows = await db.select().from(contactVerifications).where(inArray(contactVerifications.contactId, contactIds))
    .orderBy(desc(contactVerifications.checkedAt), desc(contactVerifications.createdAt), desc(contactVerifications.id));
  for (const row of rows) if (!latest.has(row.contactId)) latest.set(row.contactId, row);
  return latest;
}

/** Contacts are private to the person who found them, for 90 days. */
export async function saveContacts(db: Database, owner: { userId: string; companyId: string }, found: FoundContact[]): Promise<string[]> {
  if (!found.length) return [];
  return db.transaction(async (tx) => {
    const ids: string[] = [];
    // An expired contact counts as deleted, even before the nightly clean-up:
    // neither its old details nor its old check may come back.
    const expired = new Set((await tx.select({ email: contacts.email }).from(contacts).where(and(
      eq(contacts.userId, owner.userId), eq(contacts.companyId, owner.companyId), inArray(contacts.email, found.map(({ email }) => email)),
      lte(contacts.expiresAt, new Date()),
    )).for("update")).map(({ email }) => email));
    for (const item of found) {
      const details = { name: item.name, title: item.title, discoverySource: item.source, sourceUrl: item.sourceUrl };
      const renewed = { expiresAt: new Date(Date.now() + retentionMs), updatedAt: new Date() };
      const [row] = await tx.insert(contacts).values({ ...owner, ...details, email: item.email, expiresAt: renewed.expiresAt }).onConflictDoUpdate({
        target: [contacts.userId, contacts.companyId, contacts.email],
        set: expired.has(item.email) ? { ...details, ...renewed } : renewed,
      }).returning({ id: contacts.id, source: contacts.discoverySource, isNew: sql<boolean>`xmax = 0` });
      if (!row) throw new Error("Contact was not saved");
      ids.push(row.id);
      const official = item.source === "company_official";
      const previous = expired.has(item.email) ? undefined : (await latestVerifications(tx, [row.id])).get(row.id);
      // A finder's guess never replaces a real check, and a page that still
      // prints an address does not overrule a check that found it dead.
      if (official ? previous?.status === "invalid" : previous) continue;
      if (official && !row.isNew) {
        await tx.update(contacts).set({ discoverySource: item.source, sourceUrl: item.sourceUrl }).where(eq(contacts.id, row.id));
      }
      await tx.insert(contactVerifications).values({
        contactId: row.id, provider: item.forTests ? "test_address" : item.source, status: official || item.forTests ? "verified" : "unverified",
        confidence: item.confidence?.toFixed(4) ?? null,
        details: official ? { basis: "printed_on_official_page", sourceUrl: item.sourceUrl } : { basis: item.forTests ? "listed_for_tests" : item.source === "user" ? "typed_by_user" : "finder_search" },
      });
    }
    return ids;
  });
}

const current = () => or(isNull(contacts.expiresAt), gt(contacts.expiresAt, new Date()));

/** The contacts of several companies in two queries. The result sorts those of one company for a role. */
export async function contactsOf(db: Reader, userId: string, companyIds: string[]): Promise<(companyId: string | null, roleTitle: string | null) => ContactView[]> {
  if (!companyIds.length) return () => [];
  const wanted = and(eq(contacts.userId, userId), inArray(contacts.companyId, companyIds), current());
  // The limit is for each company, so a large one never hides the people of another.
  const numbered = db.select({ id: contacts.id, place: sql<number>`row_number() over (partition by ${contacts.companyId} order by ${contacts.createdAt} desc, ${contacts.id})`.as("place") })
    .from(contacts).where(wanted).as("numbered");
  const all = await db.select({ contact: contacts, blocked: suppressions.id }).from(contacts).innerJoin(numbered, and(eq(numbered.id, contacts.id), lte(numbered.place, 100)))
    .leftJoin(suppressions, and(eq(suppressions.userId, contacts.userId), eq(suppressions.email, sql`lower(${contacts.email})`)))
    .where(wanted);
  const checks = await latestVerifications(db, all.map(({ contact }) => contact.id));
  return (companyId, roleTitle) => ranked(all.filter(({ contact }) => contact.companyId === companyId), checks, roleTitle);
}
export const listContacts = async (db: Reader, owner: { userId: string; companyId: string }, roleTitle: string | null) =>
  (await contactsOf(db, owner.userId, [owner.companyId]))(owner.companyId, roleTitle);

function ranked(rows: { contact: typeof contacts.$inferSelect; blocked: string | null }[], checks: Awaited<ReturnType<typeof latestVerifications>>, roleTitle: string | null): ContactView[] {
  return rows.flatMap(({ contact, blocked }) => {
    if (!contact.email) return [];
    const check = checks.get(contact.id);
    const verification = check?.status ?? "unverified";
    const rank = rankContact({ email: contact.email, title: contact.title, source: contact.discoverySource, verification }, roleTitle);
    return [{
      score: blocked ? -1_000 : rank.score,
      view: {
        id: contact.id, name: contact.name, title: contact.title, email: contact.email, source: contact.discoverySource ?? "user",
        sourceUrl: contact.sourceUrl, verification,
        verifiedBy: verification === "unverified" ? null : check?.provider ?? null,
        checkedAt: verification === "unverified" ? null : check?.checkedAt.toISOString() ?? null,
        confidence: check?.confidence == null ? null : Number(check.confidence), blocked: Boolean(blocked),
        reason: check?.provider === "test_address" ? "For trying Karera out. Real companies do not get this email." : rank.reason,
      },
    }];
  }).sort((a, b) => b.score - a.score || a.view.email.localeCompare(b.view.email)).map(({ view }) => view);
}

/** Locks the row when given a transaction, so it cannot expire or vanish while it is used. */
export async function ownContact(db: Database | Transaction, userId: string, contactId: string, options: { lock?: boolean } = {}) {
  const query = db.select().from(contacts).where(and(eq(contacts.id, contactId), eq(contacts.userId, userId), current()));
  const [contact] = await (options.lock ? query.for("update") : query);
  if (!contact?.email) return null;
  const check = (await latestVerifications(db, [contact.id])).get(contact.id);
  const [blocked] = await db.select({ id: suppressions.id }).from(suppressions)
    .where(and(eq(suppressions.userId, userId), eq(suppressions.email, contact.email.toLowerCase()))).limit(1);
  return { ...contact, email: contact.email, verification: check?.status ?? "unverified", blocked: Boolean(blocked) };
}

export async function verifyContact(db: Database, hunter: Hunter, userId: string, contactId: string): Promise<Verification | "removed" | null> {
  const contact = await ownContact(db, userId, contactId);
  if (!contact) return null;
  // Do not spend a credit on an address that is already good.
  if (contact.verification === "verified") return "verified";
  try {
    const { result, confidence } = await hunter.verify(contact.email);
    const status = verificationStatus(result);
    await db.insert(contactVerifications).values({
      contactId, provider: "hunter", status, confidence: confidence?.toFixed(4) ?? null, details: { basis: "verifier", result },
    });
    return status;
  } catch (error) {
    if (!(error instanceof HunterError) || error.code !== "opted_out") throw error;
    // This person asked not to be processed, so the address is not kept.
    return db.transaction(async (tx) => {
      await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.id, contactId)).for("update");
      const [used] = await tx.select({ id: messages.id }).from(messages).where(eq(messages.contactId, contactId)).limit(1);
      if (used) {
        await tx.insert(contactVerifications).values({ contactId, provider: "hunter", status: "invalid", details: { basis: "opted_out" } });
        return "invalid" as const;
      }
      await tx.delete(contacts).where(and(eq(contacts.id, contactId), eq(contacts.userId, userId)));
      return "removed" as const;
    });
  }
}
