import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { applications, applicationScreenshots, approvals, auditEvents, jobs, jobVersions, savedAnswers, workflows } from "../db/schema";
import { enqueue } from "../queue/client";
import { missingAnswers, type AnswerMap } from "./answers";
import { approvalHash, approvalLifetimeMs, approvalPayload, applicationSubmitAction } from "./approval";
import { currentResume } from "./facts";
import { checkAnswer, isEmpty, resumeField, type AnswerValue, type FormSnapshot } from "./form";
import { postingFromJob, postingUrls, sourceJobId, type Posting, type PostingDetails } from "./posting";
import { normalizeText, questionTopic } from "./questions";
import { emptyPrepared, readPrepared, readSnapshot, type Prepared, type Reason } from "./record";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Writer = Pick<Database, "insert">;
export type ApplicationRow = typeof applications.$inferSelect;
export type ApplicationStatus = ApplicationRow["status"];
export type StoreErrorCode = "not_found" | "changed" | "busy" | "already_applied" | "invalid" | "not_ready";
export class ApplicationStoreError extends Error {
  constructor(readonly code: StoreErrorCode, message: string) {
    super(message);
    this.name = "ApplicationStoreError";
  }
}

const notFound = () => new ApplicationStoreError("not_found", "This application was not found.");
const busy = () => new ApplicationStoreError("busy", "Karera is working on this application. Wait a moment, then try again.");
/** A worker that stopped halfway leaves its status behind. Longer than any real visit. */
export const staleAfterMs = 10 * 60 * 1_000;
/** Statuses in which the person may still change answers. */
const editable: readonly ApplicationStatus[] = ["ready_for_preview", "needs_user", "failed"];

export function audit(db: Writer, row: { userId: string; workflowId: string | null; applicationId: string }, eventType: string, outcome: string, metadata: Record<string, string> = {}, requestId?: string) {
  return db.insert(auditEvents).values({
    userId: row.userId, workflowId: row.workflowId, requestId: requestId ?? null, eventType, outcome,
    metadata: { applicationId: row.applicationId, ...metadata },
  });
}

const queuePrepare = (tx: Transaction, applicationId: string) =>
  // A new key each time: the row's status, not the queue, decides whether the work is still wanted.
  enqueue("application.prepare", { applicationId }, { key: `${applicationId}:${randomUUID()}`, tx });

async function ensureJob(tx: Transaction, posting: Posting, details: PostingDetails): Promise<string> {
  const identity = and(eq(jobs.source, posting.provider), eq(jobs.sourceJobId, sourceJobId(posting)));
  await tx.insert(jobs).values({ source: posting.provider, sourceJobId: sourceJobId(posting), canonicalUrl: details.url }).onConflictDoNothing();
  const [job] = await tx.select({ id: jobs.id }).from(jobs).where(identity).limit(1);
  if (!job) throw new Error("Job row was not created");
  const normalized = {
    company: details.company, title: details.title, location: details.location, department: null, team: null,
    commitment: null, workplaceType: null, description: details.description, sourceEndpoint: postingUrls(posting).posting,
  };
  const raw = JSON.stringify(normalized);
  const [known] = await tx.select({ id: jobVersions.id }).from(jobVersions).where(eq(jobVersions.jobId, job.id)).limit(1);
  // The regular job feed owns versions. This only fills in a posting it has never seen.
  if (!known) {
    await tx.insert(jobVersions).values({
      jobId: job.id, fetchedAt: new Date(), contentHash: createHash("sha256").update(raw).digest("hex"),
      rawContent: raw, normalized, extractionVersion: "karera-application-posting-v1",
    }).onConflictDoNothing();
  }
  return job.id;
}

export async function startApplication(db: Database, userId: string, input: { posting: Posting; details: PostingDetails; draftWithAi: boolean; requestId?: string }): Promise<string> {
  return db.transaction(async (tx) => {
    // Two clicks, or two tabs, must end in one application.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`application:${userId}:${input.posting.provider}:${sourceJobId(input.posting)}`}, 0))`);
    const jobId = await ensureJob(tx, input.posting, input.details);
    const [existing] = await tx.select({ id: applications.id }).from(applications)
      .where(and(eq(applications.userId, userId), eq(applications.jobId, jobId), ne(applications.status, "cancelled")))
      .orderBy(desc(applications.createdAt)).limit(1);
    if (existing) return existing.id;
    const [workflow] = await tx.insert(workflows).values({ userId, type: "application", status: "running" }).returning({ id: workflows.id });
    const snapshot: FormSnapshot = {
      adapter: "", company: input.details.company, title: input.details.title, location: input.details.location, url: input.details.url,
      fields: [], openHash: "", filledHash: "", captcha: false,
    };
    const now = new Date();
    const [row] = await tx.insert(applications).values({
      userId, jobId, workflowId: workflow!.id, provider: input.posting.provider, status: "preparing",
      formSnapshot: snapshot, mappedFields: emptyPrepared(input.draftWithAi), createdAt: now, updatedAt: now,
    }).returning({ id: applications.id });
    await audit(tx, { userId, workflowId: workflow!.id, applicationId: row!.id }, "application.started", "success", {}, input.requestId);
    await queuePrepare(tx, row!.id);
    return row!.id;
  });
}

async function lockOwned(tx: Transaction, userId: string, id: string): Promise<ApplicationRow> {
  const [row] = await tx.select().from(applications).where(and(eq(applications.id, id), eq(applications.userId, userId))).for("update");
  if (!row) throw notFound();
  return row;
}
const isStale = (row: ApplicationRow) => Date.now() - row.updatedAt.getTime() > staleAfterMs;

export type AnswerChange = { key: string; value: AnswerValue; remember: boolean };

/** Saves the person's answers and fills the form again, so the picture always matches the answers. */
export async function saveAndPrepare(db: Database, userId: string, id: string, input: { changes: AnswerChange[]; draftWithAi?: boolean; requestId?: string }): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockOwned(tx, userId, id);
    if (!editable.includes(row.status) && !(row.status === "preparing" && isStale(row))) {
      throw row.status === "preparing" || row.status === "queued" || row.status === "submitting" ? busy()
        : new ApplicationStoreError("changed", "This application can no longer be changed.");
    }
    const snapshot = readSnapshot(row.formSnapshot);
    if (!snapshot) throw new ApplicationStoreError("invalid", "This application could not be read. Start it again from the job.");
    const prepared = readPrepared(row.mappedFields);
    const answers: AnswerMap = { ...prepared.answers };
    for (const { key, value, remember } of input.changes) {
      const field = snapshot.fields.find((item) => item.key === key);
      if (!field) throw new ApplicationStoreError("changed", "The form changed while you were editing. Reload this page.");
      const problem = checkAnswer(field, value);
      if (problem) throw new ApplicationStoreError("invalid", `${field.label}: ${problem}`);
      answers[key] = { value, source: { kind: "person" } };
      // Agreements belong to one employer, so they are never stored for reuse.
      if (remember && !isEmpty(value) && questionTopic(field) !== "consent") {
        const values = { question: field.label, answer: value, company: snapshot.company, approvedAt: new Date() };
        await tx.insert(savedAnswers).values({ userId, questionKey: normalizeText(field.label), ...values })
          .onConflictDoUpdate({ target: [savedAnswers.userId, savedAnswers.questionKey], set: values });
      }
    }
    const next: Prepared = { ...prepared, answers, draftWithAi: input.draftWithAi ?? prepared.draftWithAi };
    await tx.update(applications).set({ status: "preparing", mappedFields: next, approvalId: null, handoffReason: null, claimedAt: null, updatedAt: new Date() }).where(eq(applications.id, id));
    await audit(tx, { userId, workflowId: row.workflowId, applicationId: id }, "application.answers_saved", "success", { changed: String(input.changes.length) }, input.requestId);
    await queuePrepare(tx, id);
  });
}

/** What still stands between this application and the submit button. */
export function openIssues(snapshot: FormSnapshot, prepared: Prepared): Extract<Reason, "unknown_field" | "captcha" | "missing_answers"> | null {
  const cv = resumeField(snapshot.fields);
  const unreadable = snapshot.fields.some((field) => field.required && (field.kind === "unknown" || (field.kind === "file" && field !== cv)));
  if (unreadable) return "unknown_field";
  if (snapshot.captcha) return "captcha";
  if (missingAnswers(snapshot.fields, prepared.answers).length || (cv && !prepared.resumeAttached)) return "missing_answers";
  return null;
}

/** Records the person's yes and queues exactly what they saw. */
export async function approveApplication(db: Database, userId: string, id: string, input: { expectedHash: string; requestId?: string }): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockOwned(tx, userId, id);
    if (row.status === "queued" || row.status === "submitting") throw busy();
    if (row.status !== "ready_for_preview") throw new ApplicationStoreError("not_ready", "This application is not ready to submit.");
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, row.jobId));
    const posting = job && postingFromJob(job);
    const snapshot = readSnapshot(row.formSnapshot);
    const prepared = readPrepared(row.mappedFields);
    const payload = posting && snapshot && !openIssues(snapshot, prepared)
      ? approvalPayload({ applicationId: id, jobId: row.jobId, posting, snapshot, prepared }) : null;
    if (!payload) throw new ApplicationStoreError("not_ready", "This application is not ready to submit.");
    const hash = approvalHash(payload);
    if (hash !== input.expectedHash) throw new ApplicationStoreError("changed", "The answers changed after you opened this page. Reload and review them again.");
    if (payload.resume && (await currentResume(tx, userId))?.revision !== payload.resume.revision) {
      throw new ApplicationStoreError("changed", "Your saved CV changed. Update the preview before you submit.");
    }
    const [claimed] = await tx.select({ id: applications.id }).from(applications)
      .where(and(eq(applications.userId, userId), eq(applications.jobId, row.jobId), isNotNull(applications.claimedAt))).limit(1);
    if (claimed) throw new ApplicationStoreError("already_applied", "You already applied for this job.");
    let workflowId = row.workflowId;
    if (!workflowId) {
      const [workflow] = await tx.insert(workflows).values({ userId, type: "application", status: "running" }).returning({ id: workflows.id });
      workflowId = workflow!.id;
    }
    const now = new Date();
    const [approval] = await tx.insert(approvals).values({
      workflowId, userId, actionType: applicationSubmitAction, status: "approved", payloadHash: hash, payload,
      decisionPayload: { decision: "approve" }, decidedAt: now, expiresAt: new Date(now.getTime() + approvalLifetimeMs),
    }).returning({ id: approvals.id });
    await tx.update(applications).set({ status: "queued", workflowId, approvalId: approval!.id, handoffReason: null, updatedAt: now }).where(eq(applications.id, id));
    await audit(tx, { userId, workflowId, applicationId: id }, "application.approved", "success", { approvalId: approval!.id }, input.requestId);
    await enqueue("application.submit", { applicationId: id }, { key: approval!.id, tx });
  });
}

export const expireApproval = (tx: Transaction, approvalId: string | null) => approvalId
  ? tx.update(approvals).set({ status: "expired", updatedAt: new Date() }).where(and(eq(approvals.id, approvalId), eq(approvals.status, "approved")))
  : Promise.resolve();

/** Takes back an approval that no worker has started on. */
export async function withdrawApproval(db: Database, userId: string, id: string, requestId?: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockOwned(tx, userId, id);
    if (row.status !== "queued") throw new ApplicationStoreError("changed", "Karera has already started submitting this application.");
    await expireApproval(tx, row.approvalId);
    await tx.update(applications).set({ status: "ready_for_preview", approvalId: null, updatedAt: new Date() }).where(eq(applications.id, id));
    await audit(tx, { userId, workflowId: row.workflowId, applicationId: id }, "application.approval_withdrawn", "success", {}, requestId);
  });
}

/** Drops the application and the personal data gathered for it. */
export async function cancelApplication(db: Database, userId: string, id: string, requestId?: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockOwned(tx, userId, id);
    if (!editable.includes(row.status) && row.status !== "queued" && row.status !== "preparing") {
      throw row.status === "submitting" ? busy() : new ApplicationStoreError("changed", "An application that was sent cannot be removed here.");
    }
    await expireApproval(tx, row.approvalId);
    await tx.delete(applicationScreenshots).where(eq(applicationScreenshots.applicationId, id));
    // Earlier approvals hold a copy of the answers. The hash stays as the record of the decision.
    if (row.workflowId) {
      await tx.update(approvals).set({ payload: {}, updatedAt: new Date() })
        .where(and(eq(approvals.workflowId, row.workflowId), eq(approvals.userId, userId), eq(approvals.actionType, applicationSubmitAction)));
    }
    await tx.update(applications).set({
      status: "cancelled", approvalId: null, formSnapshot: {}, mappedFields: {}, formHash: null, handoffReason: null, claimedAt: null, updatedAt: new Date(),
    }).where(eq(applications.id, id));
    if (row.workflowId) await tx.update(workflows).set({ status: "cancelled", updatedAt: new Date() }).where(eq(workflows.id, row.workflowId));
    await audit(tx, { userId, workflowId: row.workflowId, applicationId: id }, "application.cancelled", "success", {}, requestId);
  });
}

/** The person finished on the employer's page, or found out what happened to an unclear attempt. */
export async function recordOwnSubmission(db: Database, userId: string, id: string, submitted: boolean, requestId?: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockOwned(tx, userId, id);
    const unclear = row.status === "outcome_unknown";
    if (submitted ? !unclear && !editable.includes(row.status) : !unclear) throw busy();
    const now = new Date();
    if (submitted) {
      const [other] = await tx.select({ id: applications.id }).from(applications)
        .where(and(eq(applications.userId, userId), eq(applications.jobId, row.jobId), isNotNull(applications.claimedAt), ne(applications.id, id))).limit(1);
      if (other) throw new ApplicationStoreError("already_applied", "You already recorded an application for this job.");
    }
    const reason: Reason = submitted ? "submitted_by_person" : "not_received";
    await tx.update(applications).set({
      status: submitted ? "submitted" : "needs_user", claimedAt: submitted ? row.claimedAt ?? now : null,
      submittedAt: submitted ? now : null, handoffReason: reason, updatedAt: now,
    }).where(eq(applications.id, id));
    await expireApproval(tx, row.approvalId);
    if (submitted && row.workflowId) await tx.update(workflows).set({ status: "completed", updatedAt: now }).where(eq(workflows.id, row.workflowId));
    await audit(tx, { userId, workflowId: row.workflowId, applicationId: id }, "application.outcome_reported", "success", { reported: reason }, requestId);
  });
}

/** Rows a stopped worker left behind. A half-finished submission is never tried again. */
export async function settleInterrupted(db: Database, userId?: string): Promise<void> {
  const before = new Date(Date.now() - staleAfterMs);
  const scope = (status: ApplicationStatus) => and(eq(applications.status, status), lt(applications.updatedAt, before), ...(userId ? [eq(applications.userId, userId)] : []));
  await db.update(applications).set({ status: "outcome_unknown", handoffReason: "interrupted", updatedAt: new Date() }).where(scope("submitting"));
  await db.update(applications).set({ status: "failed", handoffReason: "interrupted", updatedAt: new Date() }).where(scope("preparing"));
}

export async function listApplications(db: Database, userId: string) {
  return db.select({
    id: applications.id, status: applications.status, provider: applications.provider,
    company: sql<string | null>`${applications.formSnapshot}->>'company'`, title: sql<string | null>`${applications.formSnapshot}->>'title'`,
    location: sql<string | null>`${applications.formSnapshot}->>'location'`,
    // Whole forms are large, and only this group shows how many answers are missing.
    formSnapshot: sql<unknown>`case when ${applications.status} = 'needs_user' then ${applications.formSnapshot} end`,
    mappedFields: sql<unknown>`case when ${applications.status} = 'needs_user' then ${applications.mappedFields} end`, handoffReason: applications.handoffReason, submittedAt: applications.submittedAt,
    updatedAt: applications.updatedAt, createdAt: applications.createdAt,
  }).from(applications).where(and(eq(applications.userId, userId), inArray(applications.status,
    ["preparing", "ready_for_preview", "queued", "submitting", "submitted", "outcome_unknown", "failed", "needs_user"])))
    .orderBy(desc(applications.updatedAt), desc(applications.id)).limit(200);
}

export async function readApplication(db: Pick<Database, "select">, userId: string, id: string) {
  const [row] = await db.select({
    application: applications, job: { source: jobs.source, sourceJobId: jobs.sourceJobId, canonicalUrl: jobs.canonicalUrl },
    screenshot: applicationScreenshots.revision,
  }).from(applications).innerJoin(jobs, eq(jobs.id, applications.jobId))
    .leftJoin(applicationScreenshots, eq(applicationScreenshots.applicationId, applications.id))
    .where(and(eq(applications.id, id), eq(applications.userId, userId), ne(applications.status, "cancelled"))).limit(1);
  if (!row) throw notFound();
  return row;
}

export async function readScreenshot(db: Pick<Database, "select">, userId: string, id: string): Promise<Buffer | null> {
  const [row] = await db.select({ bytes: applicationScreenshots.bytes }).from(applicationScreenshots)
    .innerJoin(applications, eq(applications.id, applicationScreenshots.applicationId))
    .where(and(eq(applicationScreenshots.applicationId, id), eq(applications.userId, userId))).limit(1);
  return row ? Buffer.from(row.bytes) : null;
}
