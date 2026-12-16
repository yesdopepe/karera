import { and, eq, sql } from "drizzle-orm";

import { db, type Database } from "@/server/db/client";
import { candidateProfiles } from "@/server/db/schema";

import { searchPreferencesKey } from "../application-preview/profile/private-keys";
import { searchPreferencesSchema, type SearchPreferences } from "./preferences";

export async function getSearchPreferences(userId: string): Promise<SearchPreferences | null> {
  const [row] = await db.select({
    preferences: sql<unknown>`${candidateProfiles.profileData} -> ${searchPreferencesKey}::text`,
  }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).limit(1);

  const parsed = searchPreferencesSchema.safeParse(row?.preferences);
  return parsed.success ? parsed.data : null;
}

export function writeSearchPreferences(client: Pick<Database, "insert">, userId: string, preferences: SearchPreferences) {
  const namespace = { [searchPreferencesKey]: searchPreferencesSchema.parse(preferences) };
  return client.insert(candidateProfiles).values({ userId, profileData: namespace })
    .onConflictDoUpdate({
      target: candidateProfiles.userId,
      set: {
        profileData: sql`${candidateProfiles.profileData} || ${JSON.stringify(namespace)}::jsonb`,
        updatedAt: new Date(),
      },
    });
}

export function deleteSearchPreferences(client: Pick<Database, "update">, userId: string) {
  return client.update(candidateProfiles).set({
    profileData: sql`${candidateProfiles.profileData} - ${searchPreferencesKey}::text`,
    updatedAt: new Date(),
  }).where(and(eq(candidateProfiles.userId, userId), sql`${candidateProfiles.profileData} ? ${searchPreferencesKey}::text`));
}
