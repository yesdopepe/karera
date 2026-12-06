import { eq, sql } from "drizzle-orm";

import { db } from "@/server/db/client";
import { candidateProfiles } from "@/server/db/schema";

import { applicationCvKey } from "../private-keys";
import { approvedCvFactsSchema, type ApprovedCvFacts } from "./facts";

export async function getApprovedCvFacts(userId: string): Promise<ApprovedCvFacts | null> {
  const [record] = await db.select({
    prepared: sql<unknown>`${candidateProfiles.profileData} -> ${applicationCvKey}::text`,
  }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).limit(1);
  const parsed = approvedCvFactsSchema.safeParse(record?.prepared);
  return parsed.success ? parsed.data : null;
}

export function writeApprovedCvFacts(userId: string, approved: ApprovedCvFacts) {
  const namespace = { [applicationCvKey]: approved };
  return db.insert(candidateProfiles).values({ userId, profileData: namespace })
    .onConflictDoUpdate({
      target: candidateProfiles.userId,
      set: {
        profileData: sql`${candidateProfiles.profileData} || ${JSON.stringify(namespace)}::jsonb`,
        updatedAt: new Date(),
      },
    });
}

export function removeApprovedCvFacts(userId: string) {
  return db.update(candidateProfiles).set({
    profileData: sql`${candidateProfiles.profileData} - ${applicationCvKey}::text`,
    updatedAt: new Date(),
  }).where(eq(candidateProfiles.userId, userId));
}
