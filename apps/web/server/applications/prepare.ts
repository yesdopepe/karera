import { and, eq } from "drizzle-orm";

import type { Database } from "../db/client";
import { applications, applicationScreenshots, jobs } from "../db/schema";
import { createLlm, LlmError, llmConfigured, type Llm } from "../llm/client";
import { claimUsage } from "../llm/usage";
import { logger } from "../observability/logger";
import { resolveAnswers } from "./answers";
import { BrowserError, type BrowserSettings } from "./browser/session";
import { prepareForm, type PreparedForm } from "./browser/visit";
import { draftAnswers } from "./drafts";
import { currentResume, readApprovedFacts, readResumeFile, readSavedAnswers } from "./facts";
import { resumeField, type FormSnapshot } from "./form";
import { postingFromJob } from "./posting";
import { readPrepared, readSnapshot, type Prepared, type Reason } from "./record";
import { audit, openIssues } from "./store";

export type WorkDependencies = { db: Database; browser?: BrowserSettings; llm?: (userId: string) => Llm | null };

const defaultLlm = (db: Database) => (userId: string): Llm | null => llmConfigured()
  ? createLlm({ claim: () => claimUsage(db, userId, { purpose: "application-draft", limit: 40, windowSeconds: 86_400 }) }) : null;

/** Fills the employer's form, takes a picture and stops. Runs in the worker. */
export async function prepareApplication(applicationId: string, signal: AbortSignal, deps: WorkDependencies): Promise<void> {
  const { db } = deps;
  const [row] = await db.select({ application: applications, job: jobs }).from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId)).where(eq(applications.id, applicationId)).limit(1);
  // Cancelled, or already prepared by another run.
  if (row?.application.status !== "preparing") return;
  const { application, job } = row;
  const { userId } = application;
  const snapshot = readSnapshot(application.formSnapshot);
  const posting = postingFromJob(job);
  const before = readPrepared(application.mappedFields);

  const finish = async (change: Partial<typeof applications.$inferInsert> & { status: "ready_for_preview" | "needs_user" | "failed" }, screenshot?: Buffer) => {
    await db.transaction(async (tx) => {
      // The person may have cancelled or edited while the browser was open. Then this result is not wanted.
      const [updated] = await tx.update(applications).set({ ...change, updatedAt: new Date() })
        .where(and(eq(applications.id, applicationId), eq(applications.status, "preparing"), eq(applications.updatedAt, application.updatedAt)))
        .returning({ id: applications.id });
      if (!updated) return;
      if (screenshot) {
        const values = { bytes: screenshot, revision: crypto.randomUUID(), createdAt: new Date() };
        await tx.insert(applicationScreenshots).values({ applicationId, ...values })
          .onConflictDoUpdate({ target: applicationScreenshots.applicationId, set: values });
      }
      await audit(tx, { userId, workflowId: application.workflowId, applicationId }, "application.prepared",
        // Without fields nothing was filled in, so the activity list must not say it was.
        change.formSnapshot ? "success" : "failure", change.handoffReason ? { reason: change.handoffReason } : {});
    });
  };
  const fail = (handoffReason: Reason) => finish({ status: "failed", handoffReason });
  if (!posting || !snapshot) return fail("unknown_form");

  const facts = await readApprovedFacts(db, userId);
  const saved = await readSavedAnswers(db, userId);
  const resume = await currentResume(db, userId);
  const file = resume && await readResumeFile(db, userId, resume.revision);
  const llm = before.draftWithAi ? (deps.llm ?? defaultLlm(db))(userId) : null;
  let draftsUnavailable = before.draftWithAi && !llm;
  let result: PreparedForm;
  try {
    result = await prepareForm({ posting, signal, settings: deps.browser }, {
      resume: file,
      answer: async (fields) => {
        const answers = resolveAnswers({ fields, facts, saved, previous: before.answers, previousFields: snapshot.fields });
        if (!llm) return answers;
        try {
          return { ...answers, ...await draftAnswers({ fields, answers, facts, llm, job: { title: snapshot.title, company: snapshot.company } }) };
        } catch (error) {
          // Drafts are a convenience. The form is still filled and the person can answer.
          logger.warn("application_drafts_unavailable", { applicationId, code: error instanceof LlmError ? error.code : "unexpected" });
          draftsUnavailable = true;
          return answers;
        }
      },
    });
  } catch (error) {
    logger.warn("application_prepare_failed", { applicationId, code: error instanceof BrowserError ? error.code : "unexpected", error });
    return fail(error instanceof BrowserError ? (error.code === "timeout" ? "unreachable" : error.code) : "unexpected");
  }
  if (result.state === "closed") return fail("posting_closed");
  if (result.state === "unreachable") return fail("unreachable");
  if (result.state !== "filled") return finish({ status: "needs_user", handoffReason: result.state === "login" ? "login" : "unknown_form" });

  const next: FormSnapshot = {
    ...snapshot, adapter: result.adapter, fields: result.fields, openHash: result.openHash, filledHash: result.filledHash, captcha: result.captcha,
  };
  const prepared: Prepared = {
    answers: result.answers, notTaken: result.notTaken, resume: file && resumeField(result.fields) ? resume : null, resumeAttached: result.resumeAttached,
    draftWithAi: before.draftWithAi, draftsUnavailable,
  };
  const issue = openIssues(next, prepared);
  await finish({
    status: issue ? "needs_user" : "ready_for_preview", handoffReason: issue, formSnapshot: next, mappedFields: prepared, formHash: result.filledHash,
  }, result.screenshot);
  logger.info("application_prepared", { applicationId, provider: application.provider, fields: next.fields.length, answers: Object.keys(prepared.answers).length, issue });
}
