import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

import { db } from "@/server/db/client";
import { candidateResumes as rows } from "@/server/db/schema";
import { docxMime, pdfMime, type ResumeMime, type SavedResumeMetadata } from "./contract";

const metadata = {
  id: rows.revision,
  filename: rows.filename,
  mimeType: rows.mimeType,
  size: sql<number>`octet_length(${rows.bytes})`,
  updatedAt: rows.updatedAt,
};

function allowed(row: { mimeType: string }): row is { mimeType: ResumeMime } {
  return row.mimeType === pdfMime || row.mimeType === docxMime;
}

export function resumeVaultEnabled() {
  return process.env.KARERA_RESUME_VAULT === "1";
}

export async function getSavedResumeMetadata(userId: string): Promise<SavedResumeMetadata | null> {
  if (!resumeVaultEnabled()) return null;
  const [row] = await db.select(metadata).from(rows).where(eq(rows.userId, userId)).limit(1);
  return row && allowed(row) ? { ...row, mimeType: row.mimeType } : null;
}

function ownerRevision(userId: string, id: string) {
  return and(eq(rows.userId, userId), eq(rows.revision, id));
}

export async function readSavedResume(userId: string, id: string) {
  const [row] = await db.select({ ...metadata, bytes: rows.bytes }).from(rows).where(ownerRevision(userId, id)).limit(1);
  return row && allowed(row) ? { ...row, mimeType: row.mimeType } : null;
}

export async function saveResume(userId: string, expected: string | null, resume: { filename: string; mimeType: ResumeMime; bytes: Uint8Array }) {
  const data = { ...resume, bytes: Buffer.from(resume.bytes), revision: randomUUID(), updatedAt: new Date() };
  const changed = expected
    ? await db.update(rows).set(data).where(ownerRevision(userId, expected)).returning(metadata)
    : await db.insert(rows).values({ userId, ...data }).onConflictDoNothing().returning(metadata);
  const [row] = changed;
  return row && allowed(row) ? { ...row, mimeType: row.mimeType } : null;
}

export async function removeResume(userId: string, id: string) {
  const [row] = await db.delete(rows).where(ownerRevision(userId, id)).returning({ id: rows.revision });
  return Boolean(row);
}
