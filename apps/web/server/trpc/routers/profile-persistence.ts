import { sql, type SQL } from "drizzle-orm";

import { applicationContactKey } from "../../../app/account/application-preview/profile/contact-schema";
import type { Database } from "../../db/client";
import { candidateProfiles } from "../../db/schema";

type ProfilePatch = Partial<Pick<
  typeof candidateProfiles.$inferInsert,
  "headline" | "summary" | "location" | "profileData"
>>;

export function withoutApplicationContact(profileData: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(profileData).filter(([key]) => key !== applicationContactKey));
}

export function publicCandidateProfile<T extends { profileData: Record<string, unknown> }>(profile: T): T {
  return { ...profile, profileData: withoutApplicationContact(profile.profileData) };
}

export function upsertCandidateProfile(db: Pick<Database, "insert">, userId: string, input: ProfilePatch) {
  const updates: Omit<Partial<typeof candidateProfiles.$inferInsert>, "profileData"> & { profileData?: SQL } = {
    updatedAt: new Date(),
  };

  if (input.headline !== undefined) updates.headline = input.headline;
  if (input.summary !== undefined) updates.summary = input.summary;
  if (input.location !== undefined) updates.location = input.location;
  const publicData = input.profileData === undefined ? undefined : withoutApplicationContact(input.profileData);
  if (publicData !== undefined) {
    // Retain this private contact record only through the explicit application intake.
    // Generic writes otherwise still replace the unrelated public key set.
    updates.profileData = sql`${JSON.stringify(publicData)}::jsonb ||
      case when ${candidateProfiles.profileData} ? ${applicationContactKey}::text
        then jsonb_build_object(${applicationContactKey}::text, ${candidateProfiles.profileData} -> ${applicationContactKey}::text)
        else '{}'::jsonb
      end`;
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
