import type { Database } from "../db/client";
import { missingAnswers, savedAnswerFor, type AnswerSource } from "./answers";
import { approvalHash, approvalPayload, submitEnabled } from "./approval";
import { currentResume, readSavedAnswers } from "./facts";
import { resumeField, type AnswerValue, type FormField } from "./form";
import { postingFromJob, postingUrls } from "./posting";
import { questionTopic, topicReason } from "./questions";
import { readPrepared, readReason, readSnapshot, type Reason } from "./record";
import { listApplications, openIssues, readApplication, settleInterrupted, type ApplicationStatus } from "./store";

export type ApplicationSummary = {
  id: string; company: string; title: string; location: string | null; provider: "greenhouse" | "lever";
  status: ApplicationStatus; reason: Reason | null; missing: number; updatedAt: string; submittedAt: string | null;
};

export type ReviewField = Omit<FormField, "section"> & {
  section: FormField["section"];
  value: AnswerValue | null;
  source: AnswerSource | null;
  /** Why Karera leaves this one to the person. */
  personal: string | null;
  /** What the person answered to the same question before. Offered, never filled in. */
  suggestion: AnswerValue | null;
  canRemember: boolean;
  notTaken: boolean;
};

export type ApplicationView = ApplicationSummary & {
  postingUrl: string; formUrl: string;
  fields: ReviewField[];
  resume: { filename: string; attached: boolean; outdated: boolean } | null;
  hasResume: boolean;
  /** False when the form has no place for a CV. */
  takesResume: boolean;
  screenshot: string | null;
  confirmation: string | null;
  captcha: boolean;
  draftWithAi: boolean; draftsUnavailable: boolean;
  /** Present only when the application can be approved as shown. */
  approvalHash: string | null;
  submitEnabled: boolean;
};

export async function applicationList(db: Database, userId: string): Promise<ApplicationSummary[]> {
  await settleInterrupted(db, userId);
  const rows = await listApplications(db, userId);
  return rows.map((row) => {
    const snapshot = readSnapshot(row.formSnapshot);
    return {
      id: row.id, company: row.company ?? "Unknown company", title: row.title ?? "Application", location: row.location,
      provider: row.provider, status: row.status, reason: readReason(row.handoffReason),
      missing: snapshot ? missingAnswers(snapshot.fields, readPrepared(row.mappedFields).answers).length : 0,
      updatedAt: row.updatedAt.toISOString(), submittedAt: row.submittedAt?.toISOString() ?? null,
    };
  });
}

export async function applicationView(db: Database, userId: string, id: string): Promise<ApplicationView> {
  await settleInterrupted(db, userId);
  const { application: row, job, screenshot } = await readApplication(db, userId, id);
  const snapshot = readSnapshot(row.formSnapshot);
  const prepared = readPrepared(row.mappedFields);
  const posting = postingFromJob(job);
  const urls = posting ? postingUrls(posting) : { posting: job.canonicalUrl, form: job.canonicalUrl };
  const [saved, resume] = [await readSavedAnswers(db, userId), await currentResume(db, userId)];
  const fields = snapshot?.fields ?? [];
  const outdated = prepared.resume !== null && prepared.resume.revision !== resume?.revision;
  const payload = row.status === "ready_for_preview" && posting && snapshot && !outdated && !openIssues(snapshot, prepared)
    ? approvalPayload({ applicationId: id, jobId: row.jobId, posting, snapshot, prepared }) : null;
  return {
    id, company: snapshot?.company ?? "Unknown company", title: snapshot?.title ?? "Application", location: snapshot?.location ?? null,
    provider: row.provider, status: row.status, reason: readReason(row.handoffReason),
    missing: missingAnswers(fields, prepared.answers).length, updatedAt: row.updatedAt.toISOString(), submittedAt: row.submittedAt?.toISOString() ?? null,
    postingUrl: urls.posting, formUrl: urls.form,
    fields: fields.map((field) => {
      const answer = Object.hasOwn(prepared.answers, field.key) ? prepared.answers[field.key]! : null;
      const topic = questionTopic(field);
      return {
        ...field, value: answer?.value ?? null, source: answer?.source ?? null,
        personal: topic === "general" ? null : topicReason[topic],
        suggestion: answer || topic === "consent" ? null : savedAnswerFor(field, saved),
        canRemember: topic !== "consent", notTaken: prepared.notTaken.includes(field.key),
      };
    }),
    resume: prepared.resume && { filename: prepared.resume.filename, attached: prepared.resumeAttached, outdated },
    hasResume: resume !== null, takesResume: resumeField(fields) !== undefined, screenshot, confirmation: row.confirmationText, captcha: snapshot?.captcha ?? false,
    draftWithAi: prepared.draftWithAi, draftsUnavailable: prepared.draftsUnavailable,
    approvalHash: payload && approvalHash(payload), submitEnabled: submitEnabled(),
  };
}
