import { eq, sql } from "drizzle-orm";

import { db, type Database } from "@/server/db/client";
import { candidateProfiles } from "@/server/db/schema";

import { applicationContactKey, approvedContactSchema, contactForStorage, type ApprovedApplicationContact } from "./contact-schema";

export async function getApprovedApplicationContact(userId: string): Promise<ApprovedApplicationContact | null> {
  const [record] = await db.select({
    prepared: sql<unknown>`${candidateProfiles.profileData} -> ${applicationContactKey}::text`,
  }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).limit(1);
  const parsed = approvedContactSchema.safeParse(record?.prepared);
  return parsed.success ? parsed.data : null;
}

export function writeApprovedApplicationContact(
  client: Pick<Database, "insert">,
  userId: string,
  approved: ApprovedApplicationContact,
) {
  const namespace = { [applicationContactKey]: contactForStorage(approved) };
  return client.insert(candidateProfiles).values({ userId, profileData: namespace })
    .onConflictDoUpdate({
      target: candidateProfiles.userId,
      set: {
        profileData: sql`${candidateProfiles.profileData} || ${JSON.stringify(namespace)}::jsonb`,
        updatedAt: new Date(),
      },
    });
}

export function removeApprovedApplicationContact(client: Pick<Database, "update">, userId: string) {
  return client.update(candidateProfiles).set({
    profileData: sql`${candidateProfiles.profileData} - ${applicationContactKey}::text`,
    updatedAt: new Date(),
  }).where(eq(candidateProfiles.userId, userId));
}
