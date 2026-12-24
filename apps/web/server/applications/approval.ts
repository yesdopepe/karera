import { hashPayload } from "../security/payload-hash";
import { isEmpty, resumeField, type AnswerValue, type FormSnapshot } from "./form";
import type { Posting } from "./posting";
import type { Prepared } from "./record";

export const applicationSubmitAction = "application.submit";
/** An approval is for now, not for some later day when the posting or the person's facts have moved on. */
export const approvalLifetimeMs = 24 * 60 * 60 * 1_000;

/** Unset means on: sending already needs a separate approval for each application. */
export function submitEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.KARERA_APPLICATION_SUBMIT?.trim().toLowerCase();
  return !value || value === "on";
}

export type ApprovalPayload = {
  v: 1; action: typeof applicationSubmitAction; applicationId: string; jobId: string; posting: Posting; url: string;
  company: string; title: string; adapter: string; openHash: string; filledHash: string;
  answers: { key: string; question: string; value: AnswerValue }[];
  /** Null only when the form has no place for a CV. */
  resume: { revision: string; filename: string } | null;
};

/** Everything the person agrees to. Any change to it needs a new approval. */
export function approvalPayload(input: { applicationId: string; jobId: string; posting: Posting; snapshot: FormSnapshot; prepared: Prepared }): ApprovalPayload | null {
  const { applicationId, jobId, posting, snapshot, prepared } = input;
  const takesResume = resumeField(snapshot.fields) !== undefined;
  if (takesResume && !prepared.resume) return null;
  return {
    v: 1, action: applicationSubmitAction, applicationId, jobId, posting, url: snapshot.url, company: snapshot.company, title: snapshot.title,
    adapter: snapshot.adapter, openHash: snapshot.openHash, filledHash: snapshot.filledHash,
    answers: snapshot.fields.flatMap(({ key, label }) => {
      const answer = Object.hasOwn(prepared.answers, key) ? prepared.answers[key]! : null;
      return answer && !isEmpty(answer.value) ? [{ key, question: label, value: answer.value }] : [];
    }),
    resume: takesResume && prepared.resume ? { revision: prepared.resume.revision, filename: prepared.resume.filename } : null,
  };
}

export const approvalHash = (payload: ApprovalPayload): string => hashPayload(payload);
