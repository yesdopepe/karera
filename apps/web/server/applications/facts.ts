import { and, eq } from "drizzle-orm";

import { approvedContactSchema } from "../../app/account/application-preview/profile/contact-schema";
import { approvedCvFactsSchema } from "../../app/account/application-preview/profile/cv/facts";
import { applicationContactKey, applicationCvKey } from "../../app/account/application-preview/profile/private-keys";
import type { Database } from "../db/client";
import { candidateProfiles, candidateResumes, savedAnswers } from "../db/schema";
import type { ApprovedFacts, SavedAnswer } from "./answers";
import type { ResumeFile } from "./browser/adapter";

type Reader = Pick<Database, "select">;

/** Only facts the person approved for reuse. The rest of the profile stays out of applications. */
export async function readApprovedFacts(db: Reader, userId: string): Promise<ApprovedFacts> {
  const [row] = await db.select({ data: candidateProfiles.profileData }).from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).limit(1);
  const data = (row?.data ?? {}) as Record<string, unknown>;
  const contact = approvedContactSchema.safeParse(data[applicationContactKey]);
  const work = approvedCvFactsSchema.safeParse(data[applicationCvKey]);
  return { contact: contact.success ? contact.data.contact : null, work: work.success ? work.data.facts : null };
}

export async function readSavedAnswers(db: Reader, userId: string): Promise<SavedAnswer[]> {
  return db.select({ questionKey: savedAnswers.questionKey, answer: savedAnswers.answer }).from(savedAnswers).where(eq(savedAnswers.userId, userId)).limit(500);
}

export async function currentResume(db: Reader, userId: string): Promise<{ revision: string; filename: string } | null> {
  const [row] = await db.select({ revision: candidateResumes.revision, filename: candidateResumes.filename })
    .from(candidateResumes).where(eq(candidateResumes.userId, userId)).limit(1);
  return row ?? null;
}

export async function readResumeFile(db: Reader, userId: string, revision: string): Promise<ResumeFile | null> {
  const [row] = await db.select({ filename: candidateResumes.filename, mimeType: candidateResumes.mimeType, bytes: candidateResumes.bytes })
    .from(candidateResumes).where(and(eq(candidateResumes.userId, userId), eq(candidateResumes.revision, revision))).limit(1);
  return row ? { name: row.filename, mimeType: row.mimeType, buffer: Buffer.from(row.bytes) } : null;
}
