import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";

import { searchPreferencesKey } from "../../app/account/application-preview/profile/private-keys";
import { searchPreferencesSchema } from "../../app/account/onboarding/preferences";
import type { Database } from "../db/client";
import { candidateProfiles, portfolioRecords } from "../db/schema";
import { maxFacts } from "../research/fact-rules";

export type ProfileText = { profileId: string; text: string; hash: string };

/**
 * The facts a person saved or approved about their work, as one text. Contact
 * details are never included. Null when there is nothing to compare jobs with.
 */
export async function approvedProfileText(db: Pick<Database, "select">, profileId: string): Promise<ProfileText | null> {
  const [profile] = await db.select({
    headline: candidateProfiles.headline, summary: candidateProfiles.summary, data: candidateProfiles.profileData,
  }).from(candidateProfiles).where(eq(candidateProfiles.id, profileId)).limit(1);
  if (!profile) return null;
  const records = await db.select({ kind: portfolioRecords.kind, title: portfolioRecords.title, description: portfolioRecords.description }).from(portfolioRecords)
    .where(and(eq(portfolioRecords.candidateProfileId, profileId), eq(portfolioRecords.userApproved, true)))
    .orderBy(portfolioRecords.createdAt, portfolioRecords.id).limit(maxFacts);
  const search = searchPreferencesSchema.safeParse(profile.data[searchPreferencesKey]);
  // The model that compares texts reads only the first part of a long one, so what says most about a job comes first.
  const weight = ({ kind }: { kind: string }) => ["skill", "experience", "project"].indexOf(kind) + 1 || 4;
  const parts = [
    search.success ? search.data.role : "", profile.headline, profile.summary,
    ...records.sort((a, b) => weight(a) - weight(b)).map((record) => [record.title, record.description].filter(Boolean).join(": ")),
  ].map((part) => part?.trim()).filter(Boolean);
  if (!parts.length) return null;
  const text = parts.join(". ").slice(0, 2_000);
  return { profileId, text, hash: createHash("sha256").update(text).digest("hex") };
}
