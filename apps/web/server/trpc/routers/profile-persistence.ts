import type { Database } from "../../db/client";
import { candidateProfiles } from "../../db/schema";

type ProfilePatch = Partial<Pick<
  typeof candidateProfiles.$inferInsert,
  "headline" | "summary" | "location" | "profileData"
>>;

export function upsertCandidateProfile(db: Pick<Database, "insert">, userId: string, input: ProfilePatch) {
  const updates: Partial<typeof candidateProfiles.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.headline !== undefined) updates.headline = input.headline;
  if (input.summary !== undefined) updates.summary = input.summary;
  if (input.location !== undefined) updates.location = input.location;
  if (input.profileData !== undefined) updates.profileData = input.profileData;

  return db
    .insert(candidateProfiles)
    .values({
      userId,
      headline: input.headline ?? null,
      summary: input.summary ?? null,
      location: input.location ?? null,
      profileData: input.profileData ?? {},
    })
    .onConflictDoUpdate({
      target: candidateProfiles.userId,
      set: updates,
    })
    .returning();
}
