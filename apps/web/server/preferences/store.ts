import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../db/client";
import { candidateProfiles, preferenceResponses, preferenceStates } from "../db/schema";
import { extractionVersion } from "../jobs/extract";
import { dimensions, type Dimension } from "../jobs/vocabulary";
import { evidenceSchema, questionSchema, type Evidence, type Question } from "./evidence";
import type { OpenJobs } from "./propose";

/** The person has to act on this: the page was out of date or a limit was reached. */
export class PreferenceError extends Error {
  constructor(readonly code: "outdated" | "not_found" | "too_many") {
    super("Preference change refused: " + code);
    this.name = "PreferenceError";
  }
}

export const maxAnswers = 60;
const notice = z.enum(["not_configured", "limit_reached", "unavailable", "invalid_output"]);
export type ModelNotice = z.infer<typeof notice>;

const learnedSchema = z.object({
  v: z.literal(1),
  /** Rises with every change of the answers. */
  revision: z.number().int(),
  /** The revision that the stored weights belong to. */
  computed: z.number().int(),
  sd: z.record(z.string(), z.number()),
  importance: z.record(z.string(), z.number()),
  stop: z.boolean(),
  threshold: z.number(),
  question: questionSchema.nullable(),
  /** Why the question did not come from the AI model, when that was not a choice. */
  notice: notice.nullable(),
}).strict();
export type Learned = z.infer<typeof learnedSchema>;
const blank: Learned = { v: 1, revision: 0, computed: 0, sd: {}, importance: {}, stop: false, threshold: 0, question: null, notice: null };

export type StoredAnswer = { id: string; question: string; answer: string; evidence: Evidence; gain: number | null; createdAt: Date };
export type PreferenceState = { profileId: string; weights: Record<string, number>; gain: number | null; learned: Learned; answers: StoredAnswer[] };
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Pick<Database, "select">;

export async function profileIdFor(db: Pick<Database, "insert" | "select">, userId: string): Promise<string> {
  const find = () => db.select({ id: candidateProfiles.id }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).limit(1);
  const [known] = await find();
  if (known) return known.id;
  await db.insert(candidateProfiles).values({ userId }).onConflictDoNothing();
  return (await find())[0]!.id;
}

function readLearned(value: unknown): Learned {
  const parsed = learnedSchema.safeParse(value);
  return parsed.success ? parsed.data : blank;
}

async function readAnswers(db: Reader, profileId: string): Promise<StoredAnswer[]> {
  const rows = await db.select().from(preferenceResponses).where(eq(preferenceResponses.candidateProfileId, profileId))
    .orderBy(asc(preferenceResponses.round)).limit(maxAnswers);
  return rows.flatMap((row) => {
    const evidence = evidenceSchema.safeParse(row.structuredEvidence);
    return evidence.success ? [{
      id: row.id, question: row.question, answer: row.answer, evidence: evidence.data,
      gain: row.expectedInformationGain === null ? null : Number(row.expectedInformationGain), createdAt: row.createdAt,
    }] : [];
  });
}

export async function loadPreferences(db: Database, userId: string): Promise<PreferenceState> {
  const profileId = await profileIdFor(db, userId);
  const [row] = await db.select().from(preferenceStates).where(eq(preferenceStates.candidateProfileId, profileId)).limit(1);
  return {
    profileId, weights: row?.weights ?? {}, gain: row?.lastInformationGain ? Number(row.lastInformationGain) : null,
    learned: readLearned(row?.posterior), answers: await readAnswers(db, profileId),
  };
}

async function lockState(tx: Tx, profileId: string) {
  await tx.insert(preferenceStates).values({ candidateProfileId: profileId, modelVersion: "none", posterior: blank }).onConflictDoNothing();
  const [row] = await tx.select().from(preferenceStates).where(eq(preferenceStates.candidateProfileId, profileId)).for("update");
  return row!;
}

/** Locks one person's preferences. Every write goes through here, so two tabs take turns. */
export async function changePreferences<T>(db: Database, userId: string, change: (tx: Tx, state: PreferenceState) => Promise<{ learned?: Partial<Learned>; result: T }>): Promise<T> {
  const profileId = await profileIdFor(db, userId);
  return db.transaction(async (tx) => {
    const row = await lockState(tx, profileId);
    const learned = readLearned(row.posterior);
    const { learned: next, result } = await change(tx, {
      profileId, weights: row.weights, gain: null, learned, answers: await readAnswers(tx, profileId),
    });
    if (next) {
      await tx.update(preferenceStates).set({ posterior: { ...learned, ...next }, updatedAt: new Date() }).where(eq(preferenceStates.candidateProfileId, profileId));
    }
    return result;
  });
}

export async function insertAnswer(tx: Tx, profileId: string, answer: { question: string; answer: string; evidence: Evidence; gain: number | null }): Promise<string> {
  const [row] = await tx.insert(preferenceResponses).values({
    candidateProfileId: profileId, question: answer.question, answer: answer.answer, structuredEvidence: answer.evidence,
    expectedInformationGain: answer.gain?.toFixed(8),
    round: sql`(select coalesce(max(r.round), 0) + 1 from preference_responses r where r.candidate_profile_id = ${profileId}::uuid)`,
  }).returning({ id: preferenceResponses.id });
  return row!.id;
}

/** Null when the answer is not this person's. */
export async function updateAnswer(tx: Tx, profileId: string, id: string, values: { answer: string; evidence: Evidence }): Promise<boolean> {
  const rows = await tx.update(preferenceResponses).set({ answer: values.answer, structuredEvidence: values.evidence })
    .where(and(eq(preferenceResponses.id, id), eq(preferenceResponses.candidateProfileId, profileId))).returning({ id: preferenceResponses.id });
  return rows.length === 1;
}

export async function deleteAnswer(tx: Tx, profileId: string, id: string): Promise<boolean> {
  const rows = await tx.delete(preferenceResponses)
    .where(and(eq(preferenceResponses.id, id), eq(preferenceResponses.candidateProfileId, profileId))).returning({ id: preferenceResponses.id });
  return rows.length === 1;
}

/** Saves newly learned weights, unless the answers changed while they were computed. */
export async function saveLearned(db: Database, profileId: string, revision: number, values: {
  modelVersion: string; round: number; weights: Record<string, number>; gain: number; learned: Pick<Learned, "sd" | "importance" | "stop" | "threshold"> & Partial<Pick<Learned, "question" | "notice">>;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const row = await lockState(tx, profileId);
    const learned = readLearned(row.posterior);
    if (learned.revision !== revision) return false;
    // Two tabs asked for a question at once. The first one stays, so both show the same.
    if (values.learned.question && learned.question) return true;
    await tx.update(preferenceStates).set({
      modelVersion: values.modelVersion, round: values.round, weights: values.weights, lastInformationGain: values.gain.toFixed(8),
      posterior: { ...learned, ...values.learned, computed: revision } satisfies Learned, updatedAt: new Date(),
    }).where(eq(preferenceStates.candidateProfileId, profileId));
    return true;
  });
}

export function answerable(question: Question | null, id: string): Question {
  if (!question || question.id !== id) throw new PreferenceError("outdated");
  return question;
}

/** How many open jobs have each value. Null while too few have been read to say. */
export async function openJobFacts(db: Pick<Database, "execute">): Promise<OpenJobs | null> {
  const { rows } = await db.execute<{ dimension: Dimension; value: string; count: number }>(sql`
    select facts.dimension, facts.value, count(*)::int as count
    from jobs j join job_features f on f.job_version_id = j.current_version_id and f.extraction_version = ${extractionVersion} and f.status = 'ok'
    cross join lateral (values ('work_mode', f.work_mode), ('task_family', f.task_family), ('seniority', f.seniority),
      ('location_market', f.location_market), ('company_type', f.company_type), ('all', 'all')) as facts(dimension, value)
    where j.is_active and facts.value is not null group by 1, 2`);
  const read = rows.find((row) => (row.dimension as string) === "all")?.count ?? 0;
  if (read < 20) return null;
  const counts = Object.fromEntries(dimensions.map((dimension) => [dimension, {}])) as OpenJobs;
  for (const row of rows) if (row.dimension in counts) counts[row.dimension][row.value] = row.count;
  return counts;
}
