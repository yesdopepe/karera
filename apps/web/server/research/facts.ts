import { and, asc, eq, inArray } from "drizzle-orm";

import type { Database } from "../db/client";
import { candidateProfiles, portfolioRecords } from "../db/schema";
import type { Transaction } from "./evidence-store";
import { factLabels, maxFacts, type CvFactInput } from "./fact-rules";
import { foldWords, normalizeText } from "./text";

type FactRow = typeof portfolioRecords.$inferSelect;

/** One approved statement about the person. The only source for claims about them. */
export type CandidateFact = {
  id: string; kind: string; label: string; text: string; fromCv: boolean;
  /** The passage of the CV it was taken from. */
  quote: string | null;
};

const sameWords = (text: string) => foldWords(normalizeText(text));
const detail = (row: FactRow, name: "quote" | "currentRole" | "suggested") => {
  const value = row.evidenceData[name];
  return typeof value === "string" && value ? value : null;
};

function toFact(row: FactRow): CandidateFact {
  return {
    id: row.id, kind: row.kind, label: row.title, fromCv: row.evidenceData.source === "cv", quote: detail(row, "quote"),
    text: [row.description ?? row.title, row.organization].filter(Boolean).join(" \u00b7 "),
  };
}

const approvedRows = (db: Pick<Database, "select">, userId: string) =>
  db.select({ row: portfolioRecords }).from(portfolioRecords)
    .innerJoin(candidateProfiles, eq(candidateProfiles.id, portfolioRecords.candidateProfileId))
    .where(and(eq(candidateProfiles.userId, userId), eq(portfolioRecords.userApproved, true)))
    .orderBy(asc(portfolioRecords.createdAt), asc(portfolioRecords.id)).limit(maxFacts);

export async function listFacts(db: Pick<Database, "select">, userId: string): Promise<CandidateFact[]> {
  return (await approvedRows(db, userId)).map(({ row }) => toFact(row));
}

/** The approved facts for a form, and the current job title when the CV states exactly one. */
export async function readWorkFacts(db: Pick<Database, "select">, userId: string): Promise<{ role: string | null; facts: CandidateFact[] }> {
  const rows = (await approvedRows(db, userId)).map(({ row }) => row);
  const roles = [...new Set(rows.flatMap((row) => detail(row, "currentRole") ?? []))];
  return { role: roles.length === 1 ? roles[0]! : null, facts: rows.map(toFact) };
}

/** The person's profile, locked, so that two tabs cannot save the same fact twice. */
async function lockedProfile(tx: Transaction, userId: string): Promise<string> {
  await tx.insert(candidateProfiles).values({ userId }).onConflictDoNothing({ target: candidateProfiles.userId });
  const [profile] = await tx.select({ id: candidateProfiles.id }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).for("update");
  if (!profile) throw new Error("Profile is missing");
  return profile.id;
}

const approvedOf = (tx: Transaction, profileId: string) => tx.select().from(portfolioRecords)
  .where(and(eq(portfolioRecords.candidateProfileId, profileId), eq(portfolioRecords.userApproved, true)));

export function addFact(db: Database, userId: string, text: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    const candidateProfileId = await lockedProfile(tx, userId);
    const saved = await approvedOf(tx, candidateProfileId);
    const same = saved.find((row) => row.description === text);
    if (same) return same.id;
    if (saved.length >= maxFacts) return null;
    const [row] = await tx.insert(portfolioRecords).values({
      candidateProfileId, kind: "statement", title: "Added by you", description: text, userApproved: true,
      evidenceData: { source: "typed_by_user" },
    }).returning({ id: portfolioRecords.id });
    return row?.id ?? null;
  });
}

/** The words of saved facts, and the words Karera first suggested for them. */
const knownWords = (rows: readonly FactRow[]) => new Set(rows.flatMap((row) => [row.description, detail(row, "suggested")]).flatMap((text) => text ? [sameWords(text)] : []));

/** Suggestions the person does not have yet, also when they changed the wording earlier. */
export async function newFacts(db: Pick<Database, "select">, userId: string, facts: CvFactInput[]): Promise<CvFactInput[]> {
  const known = knownWords((await approvedRows(db, userId)).map(({ row }) => row));
  return facts.filter(({ text }) => !known.has(sameWords(text)));
}

/** Saves what the person ticked, all or nothing. A fact they already have is not saved again. */
export function saveCvFacts(db: Database, userId: string, facts: readonly CvFactInput[]): Promise<{ ok: true; saved: number } | { ok: false; room: number }> {
  return db.transaction(async (tx) => {
    const candidateProfileId = await lockedProfile(tx, userId);
    const approved = await approvedOf(tx, candidateProfileId);
    const known = knownWords(approved);
    const fresh = facts.filter(({ text, suggested = text }) => {
      const words = [sameWords(text), sameWords(suggested)];
      if (words.some((item) => known.has(item))) return false;
      words.forEach((item) => known.add(item));
      return true;
    });
    if (approved.length + fresh.length > maxFacts) return { ok: false, room: Math.max(0, maxFacts - approved.length) };
    const now = Date.now();
    if (fresh.length) await tx.insert(portfolioRecords).values(fresh.map(({ kind, text, quote, currentRole, suggested }, index) => {
      // One millisecond apart keeps the order of the checklist.
      const time = new Date(now + index);
      return {
        candidateProfileId, kind, title: factLabels[kind], description: text, userApproved: true, createdAt: time, updatedAt: time,
        evidenceData: {
          source: "cv", quote,
          ...(currentRole && text.includes(currentRole) ? { currentRole } : {}), ...(suggested && suggested !== text ? { suggested } : {}),
        },
      };
    }));
    return { ok: true, saved: fresh.length };
  });
}

/** New wording gets a new record, because a draft may point at the old words. */
export function editFact(db: Database, userId: string, factId: string, text: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const candidateProfileId = await lockedProfile(tx, userId);
    const row = (await approvedOf(tx, candidateProfileId)).find(({ id }) => id === factId);
    if (!row) return false;
    if (toFact(row).text === text) return true;
    await tx.update(portfolioRecords).set({ userApproved: false, updatedAt: new Date() }).where(eq(portfolioRecords.id, factId));
    const { currentRole: role, ...evidence } = row.evidenceData;
    await tx.insert(portfolioRecords).values({
      candidateProfileId, kind: row.kind, title: row.title, url: row.url, description: text, userApproved: true, createdAt: row.createdAt,
      evidenceData: {
        ...evidence, ...(typeof role === "string" && text.includes(role) ? { currentRole: role } : {}),
        ...(evidence.source === "cv" ? { suggested: detail(row, "suggested") ?? row.description } : {}),
      },
    });
    return true;
  });
}

/** Kept but no longer approved: a draft may still point at it, and will be refused. */
export async function removeFact(db: Database, userId: string, factId: string): Promise<boolean> {
  const profile = db.select({ id: candidateProfiles.id }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId));
  const rows = await db.update(portfolioRecords).set({ userApproved: false, updatedAt: new Date() })
    .where(and(eq(portfolioRecords.id, factId), eq(portfolioRecords.userApproved, true), inArray(portfolioRecords.candidateProfileId, profile)))
    .returning({ id: portfolioRecords.id });
  return rows.length > 0;
}

export async function ownsApprovedFacts(tx: Transaction, userId: string, ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const rows = await tx.select({ id: portfolioRecords.id }).from(portfolioRecords)
    .innerJoin(candidateProfiles, eq(candidateProfiles.id, portfolioRecords.candidateProfileId))
    .where(and(inArray(portfolioRecords.id, ids), eq(portfolioRecords.userApproved, true), eq(candidateProfiles.userId, userId)))
    .for("share", { of: portfolioRecords });
  return new Set(rows.map(({ id }) => id)).size === new Set(ids).size;
}
