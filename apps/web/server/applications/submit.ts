import { and, eq } from "drizzle-orm";

import { applications, approvals, jobs, workflows } from "../db/schema";
import { logger } from "../observability/logger";
import { hashPayload } from "../security/payload-hash";
import { applicationSubmitAction, approvalHash, approvalPayload, submitEnabled, type ApprovalPayload } from "./approval";
import { submitForm, type SubmitResult } from "./browser/visit";
import type { ResumeFile } from "./browser/adapter";
import { readResumeFile } from "./facts";
import { postingFromJob } from "./posting";
import type { WorkDependencies } from "./prepare";
import { readPrepared, readSnapshot, type Reason } from "./record";
import { audit, expireApproval, openIssues, settleInterrupted, type ApplicationRow, type Transaction } from "./store";

type Claim = { row: ApplicationRow; payload: ApprovalPayload; resume: ResumeFile | null };

const uniqueViolation = (error: unknown): boolean => {
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) if ((cause as { code?: unknown }).code === "23505") return true;
  return false;
};

/** Rechecks everything the approval covers, then marks the row before any request is made. */
async function claim(tx: Transaction, applicationId: string): Promise<Claim | null> {
  const [row] = await tx.select().from(applications).where(eq(applications.id, applicationId)).for("update");
  if (row?.status !== "queued") return null;
  const release = async (reason: Reason) => {
    if (row.approvalId) await tx.update(approvals).set({ status: "expired", updatedAt: new Date() }).where(eq(approvals.id, row.approvalId));
    await tx.update(applications).set({ status: "ready_for_preview", approvalId: null, handoffReason: reason, updatedAt: new Date() }).where(eq(applications.id, applicationId));
    await audit(tx, { userId: row.userId, workflowId: row.workflowId, applicationId }, "application.submit_stopped", "failure", { reason });
    return null;
  };
  if (!submitEnabled()) return release("submit_off");
  const [approval] = row.approvalId ? await tx.select().from(approvals).where(eq(approvals.id, row.approvalId)).for("update") : [];
  const [workflow] = row.workflowId ? await tx.select({ status: workflows.status }).from(workflows).where(eq(workflows.id, row.workflowId)) : [];
  if (!approval || approval.userId !== row.userId || approval.actionType !== applicationSubmitAction || approval.status !== "approved"
    || !workflow || workflow.status === "cancelled") return release("approval_stale");
  if (!approval.expiresAt || approval.expiresAt.getTime() <= Date.now()) return release("approval_expired");
  const [job] = await tx.select().from(jobs).where(eq(jobs.id, row.jobId));
  const posting = job && postingFromJob(job);
  const snapshot = readSnapshot(row.formSnapshot);
  const prepared = readPrepared(row.mappedFields);
  const payload = posting && snapshot && !openIssues(snapshot, prepared)
    ? approvalPayload({ applicationId, jobId: row.jobId, posting, snapshot, prepared }) : null;
  if (!payload || approvalHash(payload) !== approval.payloadHash || hashPayload(approval.payload) !== approval.payloadHash) return release("approval_stale");
  // Reads by revision, so a CV replaced since the approval is not found.
  const resume = payload.resume && await readResumeFile(tx, row.userId, payload.resume.revision);
  if (payload.resume && !resume) return release("approval_stale");
  const now = new Date();
  await tx.update(applications).set({ status: "submitting", claimedAt: now, updatedAt: now }).where(eq(applications.id, applicationId));
  return { row, payload, resume };
}

/** One approved application, sent at most once. Runs in the worker. */
export async function submitApplication(applicationId: string, signal: AbortSignal, deps: WorkDependencies): Promise<void> {
  const { db } = deps;
  await settleInterrupted(db);
  let claimed: Claim | null;
  try {
    claimed = await db.transaction((tx) => claim(tx, applicationId));
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    // Another application for the same job was already sent.
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ approvalId: applications.approvalId }).from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.status, "queued"))).for("update");
      if (!row) return;
      await expireApproval(tx, row.approvalId);
      await tx.update(applications).set({ status: "failed", approvalId: null, handoffReason: "already_applied", updatedAt: new Date() }).where(eq(applications.id, applicationId));
    });
    return;
  }
  if (!claimed) return;
  const { row, payload, resume } = claimed;
  const result = await submitForm({ posting: payload.posting, signal, settings: deps.browser }, {
    adapter: payload.adapter, openHash: payload.openHash, filledHash: payload.filledHash, resume,
    answers: Object.fromEntries(payload.answers.map(({ key, value }) => [key, value])),
  });
  await db.transaction((tx) => record(tx, row, result));
  logger.info("application_submit_finished", { applicationId, provider: row.provider, state: result.state, reason: result.state === "not_sent" ? result.reason : null });
}

async function record(tx: Transaction, row: ApplicationRow, result: SubmitResult): Promise<void> {
  const now = new Date();
  const here = and(eq(applications.id, row.id), eq(applications.status, "submitting"));
  const log = (outcome: string, metadata: Record<string, string> = {}) =>
    audit(tx, { userId: row.userId, workflowId: row.workflowId, applicationId: row.id }, "application.submit_finished", outcome, metadata);
  if (result.state === "submitted") {
    await tx.update(applications).set({ status: "submitted", confirmationText: result.confirmation, submittedAt: now, handoffReason: null, updatedAt: now }).where(here);
    if (row.workflowId) await tx.update(workflows).set({ status: "completed", updatedAt: now }).where(eq(workflows.id, row.workflowId));
    await log("success");
    return;
  }
  if (result.state === "unknown") {
    // The claim stays, so nothing can send this application again.
    await tx.update(applications).set({ status: "outcome_unknown", updatedAt: now }).where(here);
    await log("unknown");
    return;
  }
  // Nothing was sent. Free the job, and use up the approval so a new try needs a new yes.
  const status = result.reason === "unreachable" ? "ready_for_preview" : result.reason === "posting_closed" ? "failed" : "needs_user";
  await tx.update(applications).set({ status, claimedAt: null, approvalId: null, handoffReason: result.reason, updatedAt: now }).where(here);
  if (row.approvalId) await tx.update(approvals).set({ status: "expired", updatedAt: now }).where(eq(approvals.id, row.approvalId));
  await log("failure", { reason: result.reason });
}
