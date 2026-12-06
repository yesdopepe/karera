import { sql, type SQL } from "drizzle-orm";

import { applicationPrivateKeys } from "../../../app/account/application-preview/profile/private-keys";
import type { Database } from "../../db/client";
import { candidateProfiles } from "../../db/schema";

type ProfilePatch = Partial<Pick<
  typeof candidateProfiles.$inferInsert,
  "headline" | "summary" | "location" | "profileData"
>>;

export function withoutPrivateApplicationFacts(profileData: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(profileData).filter(([key]) => !applicationPrivateKeys.some((reserved) => reserved === key)));
}

export function publicCandidateProfile<T extends { profileData: Record<string, unknown> }>(profile: T): T {
  return { ...profile, profileData: withoutPrivateApplicationFacts(profile.profileData) };
}

export function upsertCandidateProfile(db: Pick<Database, "insert">, userId: string, input: ProfilePatch) {
  const updates: Omit<Partial<typeof candidateProfiles.$inferInsert>, "profileData"> & { profileData?: SQL } = {
    updatedAt: new Date(),
  };

  if (input.headline !== undefined) updates.headline = input.headline;
  if (input.summary !== undefined) updates.summary = input.summary;
  if (input.location !== undefined) updates.location = input.location;
  const publicData = input.profileData === undefined ? undefined : withoutPrivateApplicationFacts(input.profileData);
  if (publicData !== undefined) {
    // Private namespaces are approved only through application intake.
    const reserved = applicationPrivateKeys.map((key) =>
      sql`case when ${candidateProfiles.profileData} ? ${key}::text
        then jsonb_build_object(${key}::text, ${candidateProfiles.profileData} -> ${key}::text)
        else '{}'::jsonb end`);
    updates.profileData = sql`${JSON.stringify(publicData)}::jsonb || ${sql.join(reserved, sql` || `)}`;
  }

  return db
    .insert(candidateProfiles)
    .values({
      userId,
      headline: input.headline ?? null,
      summary: input.summary ?? null,
      location: input.location ?? null,
      profileData: publicData ?? {},
    })
    .onConflictDoUpdate({
      target: candidateProfiles.userId,
      set: updates,
    })
    .returning();
}
