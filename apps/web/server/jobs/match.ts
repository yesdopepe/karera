import { eq, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { profileEmbeddings, profileMatches } from "../db/schema";
import { embeddingModel, type Embed } from "./embedder";
import { approvedProfileText } from "./profile-text";

const dot = (a: readonly number[], b: readonly number[]) => {
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += a[index]! * b[index]!;
  return sum;
};

/** Removes the scores and the vector made from facts that the person withdrew. */
export async function forgetMatch(db: Database, profileId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // The same order as matchProfile, so the two take turns instead of waiting on each other.
    await tx.delete(profileEmbeddings).where(eq(profileEmbeddings.candidateProfileId, profileId));
    await tx.delete(profileMatches).where(eq(profileMatches.candidateProfileId, profileId));
  });
}

/** Compares one approved profile with every open job and replaces its stored scores. */
export async function matchProfile(db: Database, profileId: string, embed: Embed): Promise<number> {
  const profile = await approvedProfileText(db, profileId);
  if (!profile) {
    await forgetMatch(db, profileId);
    return 0;
  }
  const [stored] = await db.select().from(profileEmbeddings).where(eq(profileEmbeddings.candidateProfileId, profileId)).limit(1);
  const embedding = stored?.textHash === profile.hash && stored.model === embeddingModel
    ? stored.embedding : (await embed([profile.text], "query"))[0]!;

  const scores: { job_id: string; score: number }[] = [];
  let after = "00000000-0000-0000-0000-000000000000";
  while (true) {
    const { rows } = await db.execute<{ id: string; embedding: number[] }>(sql`
      select j.id, e.embedding from jobs j
      join job_embeddings e on e.job_version_id = j.current_version_id and e.model = ${embeddingModel}
      where j.is_active and j.id > ${after}::uuid order by j.id limit 1000`);
    for (const row of rows) scores.push({ job_id: row.id, score: dot(embedding, row.embedding) });
    if (rows.length < 1_000) break;
    after = rows[rows.length - 1]!.id;
  }
  await db.transaction(async (tx) => {
    // Upserting this row first also makes two runs for one profile take turns.
    await tx.insert(profileEmbeddings).values({ candidateProfileId: profileId, model: embeddingModel, textHash: profile.hash, embedding })
      .onConflictDoUpdate({ target: profileEmbeddings.candidateProfileId, set: { model: embeddingModel, textHash: profile.hash, embedding, updatedAt: new Date() } });
    await tx.delete(profileMatches).where(eq(profileMatches.candidateProfileId, profileId));
    await tx.execute(sql`insert into profile_matches (candidate_profile_id, job_id, score)
      select ${profileId}::uuid, r.job_id, r.score from jsonb_to_recordset(${JSON.stringify(scores)}::jsonb) as r(job_id uuid, score real)
      join jobs j on j.id = r.job_id`);
  });
  return scores.length;
}
