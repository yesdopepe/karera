import { and, asc, eq } from "drizzle-orm";

import type { Database } from "../db/client";
import { evidenceChunks, sourceSnapshots } from "../db/schema";
import { makePilotReview } from "./pilot";
import { gatherIkasResearch, reviewedTopic, type OfficialChannel, type ResearchInput, type SourceCapture } from "./research";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const researchExtraction = "reviewed-fragments/v2";

async function saveCapture(tx: Transaction, capture: SourceCapture, channel: OfficialChannel | null = null) {
  // The careers channel extraction is unchanged. For documentation, persist
  // the complete reviewed context: v1 URL/hash pairs remain immutable.
  const extraction = capture.id === "company-about" ? "reviewed-fragments/v1" : researchExtraction;
  await tx.insert(sourceSnapshots).values({
    type: "company_official", url: capture.url, title: capture.label, content: capture.content,
    contentHash: capture.contentHash, fetchedAt: new Date(capture.capturedAt),
    metadata: {
      extraction, sourceId: capture.id, responseSha256: capture.responseHash,
      ...(channel ? { contactCandidate: channel } : {}),
    },
  }).onConflictDoNothing({ target: [sourceSnapshots.url, sourceSnapshots.contentHash] });

  const [snapshot] = await tx.select().from(sourceSnapshots).where(and(
    eq(sourceSnapshots.url, capture.url), eq(sourceSnapshots.contentHash, capture.contentHash),
  ));
  if (!snapshot || snapshot.type !== "company_official" || snapshot.content !== capture.content ||
      snapshot.metadata.sourceId !== capture.id || snapshot.metadata.extraction !== extraction) {
    throw new Error("Official snapshot does not match captured evidence");
  }
  await tx.insert(evidenceChunks).values(capture.chunks.map((chunk, ordinal) => ({
    sourceSnapshotId: snapshot.id, ordinal, text: chunk.text, contentHash: chunk.hash,
  }))).onConflictDoNothing({ target: [evidenceChunks.sourceSnapshotId, evidenceChunks.ordinal] });
  const chunks = await tx.select({
    id: evidenceChunks.id, ordinal: evidenceChunks.ordinal, hash: evidenceChunks.contentHash, text: evidenceChunks.text,
  }).from(evidenceChunks).where(eq(evidenceChunks.sourceSnapshotId, snapshot.id)).orderBy(asc(evidenceChunks.ordinal));
  if (chunks.length !== capture.chunks.length || chunks.some((chunk, i) =>
    chunk.ordinal !== i || chunk.hash !== capture.chunks[i].hash || chunk.text !== capture.chunks[i].text)) {
    throw new Error("Stored chunks do not match captured evidence");
  }
  return {
    snapshotId: snapshot.id, url: capture.url, label: capture.label, capturedAt: snapshot.fetchedAt.toISOString(),
    hash: snapshot.contentHash, chunks,
  };
}

/** Only public artifacts are stored. Personal profile, messages and send jobs are never touched. */
export async function prepareSourceBackedResearch(database: Database, input: ResearchInput, fetcher: typeof fetch = fetch) {
  const gathered = await gatherIkasResearch(input, fetcher);
  if (gathered.state !== "available") return gathered;
  const pilot = makePilotReview(input);
  if (!pilot) return { state: "unsupported" } as const;
  return database.transaction(async (tx) => {
    const evidence = await saveCapture(tx, gathered.factCapture);
    const channelSource = gathered.channelCapture
      ? await saveCapture(tx, gathered.channelCapture, gathered.channel)
      : null;
    // Build only the curated claim attached to its own verified snapshot.
    // The recipient is omitted; this preview is not a deliverable message.
    const draft = {
      subject: pilot.draft.subject,
      body: pilot.draft.body,
      claims: pilot.draft.claims.map((claim) => ({ ...claim, evidenceIds: evidence.chunks.map(({ id }) => id) })),
    };
    return {
      state: "available", draft, evidence,
      channel: channelSource && gathered.channel ? {
        ...gathered.channel, snapshotId: channelSource.snapshotId,
        capturedAt: channelSource.capturedAt, evidenceHash: channelSource.hash,
      } : null,
      canSend: false,
    } as const;
  });
}

export type ResearchView = Awaited<ReturnType<typeof prepareSourceBackedResearch>>;

// Browser reads can warn about stored drift without a provider read or row
// locks. A later decision must still reconstruct under its transaction locks.
export function readResearchReview(database: Database, input: ResearchInput, snapshotId: string) {
  return reconstructResearchReview(database, input, snapshotId, false);
}

// Reconstruct the approved claim from server-owned templates and public
// evidence, not from a draft, URL, recipient or fragment sent by a browser.
// Lock the snapshot and chunks through the review/decision transaction.
export function researchReview(tx: Transaction, input: ResearchInput, snapshotId: string) {
  return reconstructResearchReview(tx, input, snapshotId, true);
}

async function reconstructResearchReview(
  db: Database | Transaction, input: ResearchInput, snapshotId: string, lock: boolean,
) {
  const topic = reviewedTopic(input.claim);
  const review = makePilotReview(input);
  if (!topic || !review) return null;
  const snapshotQuery = db.select().from(sourceSnapshots).where(and(
    eq(sourceSnapshots.id, snapshotId), eq(sourceSnapshots.type, "company_official"),
    eq(sourceSnapshots.url, topic.url), eq(sourceSnapshots.contentHash, topic.hash),
  ));
  const [snapshot] = await (lock ? snapshotQuery.for("share") : snapshotQuery);
  if (!snapshot || snapshot.content !== topic.content || snapshot.metadata?.sourceId !== topic.id ||
      snapshot.metadata.extraction !== researchExtraction) return null;
  const chunkQuery = db.select({
    id: evidenceChunks.id, ordinal: evidenceChunks.ordinal, hash: evidenceChunks.contentHash, text: evidenceChunks.text,
  }).from(evidenceChunks).where(eq(evidenceChunks.sourceSnapshotId, snapshotId))
    .orderBy(asc(evidenceChunks.ordinal)).limit(topic.chunks.length + 1);
  const chunks = await (lock ? chunkQuery.for("share") : chunkQuery);
  if (chunks.length !== topic.chunks.length || chunks.some((chunk, index) =>
    chunk.ordinal !== index || chunk.text !== topic.chunks[index].text || chunk.hash !== topic.chunks[index].hash)) return null;
  return {
    ...review,
    draft: { ...review.draft, claims: review.draft.claims.map((claim) => ({
      ...claim, evidenceIds: chunks.map(({ id }) => id),
    })) },
    capture: { extraction: researchExtraction, snapshotId: snapshot.id, capturedAt: snapshot.fetchedAt.toISOString(), hash: snapshot.contentHash, chunks },
  };
}
