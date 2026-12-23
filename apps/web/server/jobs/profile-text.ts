import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";

import { approvedCvFactsSchema } from "../../app/account/application-preview/profile/cv/facts";
import { applicationCvKey, searchPreferencesKey } from "../../app/account/application-preview/profile/private-keys";
import { searchPreferencesSchema } from "../../app/account/onboarding/preferences";
import type { Database } from "../db/client";
import { candidateProfiles, portfolioRecords } from "../db/schema";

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
  const records = await db.select({ title: portfolioRecords.title, description: portfolioRecords.description }).from(portfolioRecords)
    .where(and(eq(portfolioRecords.candidateProfileId, profileId), eq(portfolioRecords.userApproved, true)))
    .orderBy(portfolioRecords.createdAt, portfolioRecords.id).limit(20);
  const search = searchPreferencesSchema.safeParse(profile.data[searchPreferencesKey]);
  const cv = approvedCvFactsSchema.safeParse(profile.data[applicationCvKey]);
  const parts = [
    search.success ? search.data.role : "", cv.success ? cv.data.facts.role : "", profile.headline,
    cv.success ? cv.data.facts.skills : "", cv.success ? cv.data.facts.project : "", profile.summary,
    ...records.map((record) => [record.title, record.description].filter(Boolean).join(": ")),
  ].map((part) => part?.trim()).filter(Boolean);
  if (!parts.length) return null;
  const text = parts.join(". ").slice(0, 2_000);
  return { profileId, text, hash: createHash("sha256").update(text).digest("hex") };
}
