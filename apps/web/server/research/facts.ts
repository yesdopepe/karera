import { and, asc, eq, inArray, like, sql } from "drizzle-orm";
import { z } from "zod";

import { approvedCvFactsSchema, cvFactFields, cvFactKeys } from "../../app/account/application-preview/profile/cv/facts";
import { applicationCvKey } from "../../app/account/application-preview/profile/private-keys";
import type { Database } from "../db/client";
import { candidateProfiles, portfolioRecords } from "../db/schema";
import type { Transaction } from "./evidence-store";

/** One approved statement about the person. The only source for claims about them. */
export type CandidateFact = { id: string; label: string; text: string; fromCv: boolean };

export const factInput = z.object({
  text: z.string().trim().min(8).max(300).refine((value) => !/[\r\n\p{Cc}\p{Cf}]/u.test(value), "Use one line.")
    .refine((value) => !/@/.test(value) && !/\d[\d ().+-]{7,}\d/.test(value), "Leave out contact details."),
}).strict();

const cvKind = "cv_";

/**
 * Mirrors the CV facts the person approved into portfolio records, so a sent
 * sentence can point at the exact wording. Changed wording gets a new record.
 */
async function syncCvFacts(tx: Transaction, userId: string) {
  const [profile] = await tx.select({ id: candidateProfiles.id, prepared: sql<unknown>`${candidateProfiles.profileData} -> ${applicationCvKey}::text` })
    .from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).for("update");
  if (!profile) return null;
  const approved = approvedCvFactsSchema.safeParse(profile.prepared);
  const wanted = new Map(approved.success
    ? cvFactKeys.flatMap((key) => approved.data.facts[key] ? [[cvKind + key, approved.data.facts[key]] as const] : []) : []);
  const saved = await tx.select().from(portfolioRecords).where(and(
    eq(portfolioRecords.candidateProfileId, profile.id), eq(portfolioRecords.userApproved, true), like(portfolioRecords.kind, "cv\\_%")));
  const stale = saved.filter((row) => wanted.get(row.kind) !== row.description);
  if (stale.length) {
    await tx.update(portfolioRecords).set({ userApproved: false, updatedAt: new Date() })
      .where(inArray(portfolioRecords.id, stale.map(({ id }) => id)));
  }
  for (const [kind, text] of wanted) {
    if (saved.some((row) => row.kind === kind && row.description === text)) continue;
    const key = kind.slice(cvKind.length) as keyof typeof cvFactFields;
    await tx.insert(portfolioRecords).values({
      candidateProfileId: profile.id, kind, title: cvFactFields[key].label, description: text, userApproved: true,
      evidenceData: { source: "approved_cv_facts" },
    });
  }
  return profile.id;
}

export function listFacts(db: Database, userId: string): Promise<CandidateFact[]> {
  return db.transaction(async (tx) => {
    const profileId = await syncCvFacts(tx, userId);
    if (!profileId) return [];
    const rows = await tx.select().from(portfolioRecords)
      .where(and(eq(portfolioRecords.candidateProfileId, profileId), eq(portfolioRecords.userApproved, true)))
      .orderBy(asc(portfolioRecords.createdAt), asc(portfolioRecords.id)).limit(40);
    return rows.map((row) => ({
      id: row.id, label: row.title, fromCv: row.kind.startsWith(cvKind),
      text: [row.description ?? row.title, row.organization].filter(Boolean).join(" \u00b7 "),
    }));
  });
}

export function addFact(db: Database, userId: string, text: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    await tx.insert(candidateProfiles).values({ userId }).onConflictDoNothing({ target: candidateProfiles.userId });
    const [profile] = await tx.select({ id: candidateProfiles.id }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).for("update");
    if (!profile) return null;
    const own = and(eq(portfolioRecords.candidateProfileId, profile.id), eq(portfolioRecords.userApproved, true));
    const saved = await tx.select({ id: portfolioRecords.id, text: portfolioRecords.description }).from(portfolioRecords).where(own);
    const same = saved.find((row) => row.text === text);
    if (same) return same.id;
    if (saved.length >= 30) return null;
    const [row] = await tx.insert(portfolioRecords).values({
      candidateProfileId: profile.id, kind: "statement", title: "Added by you", description: text, userApproved: true,
      evidenceData: { source: "typed_by_user" },
    }).returning({ id: portfolioRecords.id });
    return row?.id ?? null;
  });
}

/** Kept but no longer approved: a draft may still point at it, and will be refused. */
export async function removeFact(db: Database, userId: string, factId: string): Promise<boolean> {
  const profile = db.select({ id: candidateProfiles.id }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId));
  const rows = await db.update(portfolioRecords).set({ userApproved: false, updatedAt: new Date() })
    .where(and(eq(portfolioRecords.id, factId), eq(portfolioRecords.kind, "statement"), inArray(portfolioRecords.candidateProfileId, profile)))
    .returning({ id: portfolioRecords.id });
  return rows.length > 0;
}

export async function ownsApprovedFacts(tx: Transaction, userId: string, ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  // The CV may have changed on another page since these facts were last listed.
  await syncCvFacts(tx, userId);
  const rows = await tx.select({ id: portfolioRecords.id }).from(portfolioRecords)
    .innerJoin(candidateProfiles, eq(candidateProfiles.id, portfolioRecords.candidateProfileId))
    .where(and(inArray(portfolioRecords.id, ids), eq(portfolioRecords.userApproved, true), eq(candidateProfiles.userId, userId)))
    .for("share", { of: portfolioRecords });
  return new Set(rows.map(({ id }) => id)).size === new Set(ids).size;
}
