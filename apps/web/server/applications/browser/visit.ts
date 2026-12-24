import type { AnswerMap } from "../answers";
import { formHash, isEmpty, resumeField, type AnswerValue, type FormField } from "../form";
import type { Posting } from "../posting";
import { adapterFor } from "./index";
import type { FormAdapter, ResumeFile } from "./adapter";
import { sameAnswer } from "./controls";
import { withFormSession, type BrowserSettings, type FormSession } from "./session";

export type VisitTarget = { posting: Posting; signal: AbortSignal; settings?: BrowserSettings };
type Unusable = { state: "closed" | "login" | "unrecognised" | "unreachable" };

/** A fresh page load of the form, or why there is none. */
async function openForm(session: FormSession, adapter: FormAdapter, posting: Posting): Promise<Unusable | { state: "form"; captcha: boolean }> {
  let opened;
  try {
    opened = await adapter.open(session.page, posting);
  } catch {
    return { state: session.redirectedAway ? "unrecognised" : "unreachable" };
  }
  return opened.state === "form" ? { state: "form", captcha: opened.captcha || session.captchaRequested } : opened;
}

type FillResult = { fields: FormField[]; answers: AnswerMap; notTaken: string[] };

/**
 * Fills the form, then looks again: an answer can bring up a follow-up question.
 * `answer` is asked once for every question that appears.
 */
async function fillForm(session: FormSession, adapter: FormAdapter, first: FormField[], answer: (fields: FormField[]) => Promise<AnswerMap>): Promise<FillResult> {
  const { page } = session;
  const answers: AnswerMap = {};
  const notTaken: string[] = [];
  const asked = new Set<string>();
  let fields = first;
  for (let round = 0; round < 4; round += 1) {
    const fresh = fields.filter(({ key }) => !asked.has(key));
    if (!fresh.length) break;
    fresh.forEach(({ key }) => asked.add(key));
    const chosen = await answer(fresh);
    session.mode = "filling";
    for (const field of fresh) {
      const prepared = Object.hasOwn(chosen, field.key) ? chosen[field.key]! : null;
      if (!prepared) continue;
      if (isEmpty(prepared.value)) {
        // Left blank on purpose, so a choice the employer made in advance has to go.
        const preset = field.kind === "file" || field.kind === "unknown" ? null : await adapter.current(page, field).catch(() => null);
        if (!isEmpty(preset)) await adapter.fill(page, field, prepared.value).catch(() => null);
        answers[field.key] = prepared;
        continue;
      }
      const shown = await adapter.fill(page, field, prepared.value).catch(() => null);
      // A search field shows the result it found, and that is what gets reviewed.
      if (field.kind === "lookup" ? shown !== null && !isEmpty(shown) : sameAnswer(field, shown, prepared.value)) {
        answers[field.key] = { ...prepared, value: field.kind === "lookup" ? shown! : prepared.value };
      } else notTaken.push(field.key);
    }
    fields = await adapter.read(page, fields);
  }
  return { fields, answers, notTaken };
}

/** Values the form shows that nobody chose, such as a preselected option. */
async function presetValues(session: FormSession, adapter: FormAdapter, fields: readonly FormField[], answers: AnswerMap): Promise<Record<string, AnswerValue>> {
  const preset: Record<string, AnswerValue> = {};
  for (const field of fields) {
    if (field.kind === "file" || field.kind === "unknown") continue;
    if (Object.hasOwn(answers, field.key) && !isEmpty(answers[field.key]!.value)) continue;
    const shown = await adapter.current(session.page, field);
    if (!isEmpty(shown)) preset[field.key] = shown!;
  }
  return preset;
}

export type PreparedForm = Unusable | {
  state: "filled";
  adapter: string;
  fields: FormField[];
  answers: AnswerMap;
  /** Answers the form did not accept, by field key. */
  notTaken: string[];
  openHash: string;
  filledHash: string;
  captcha: boolean;
  resumeAttached: boolean;
  screenshot: Buffer;
};

const maxScreenshot = 5 * 1024 * 1024;

/** Fills the employer's real page and stops. Nothing that could change anything there is let through. */
export function prepareForm({ posting, signal, settings = {} }: VisitTarget, input: {
  answer: (fields: FormField[]) => Promise<AnswerMap>; resume: ResumeFile | null;
}): Promise<PreparedForm> {
  const adapter = adapterFor(posting);
  return withFormSession(adapter.policy(posting), signal, settings, async (session) => {
    const { page } = session;
    const opened = await openForm(session, adapter, posting);
    if (opened.state !== "form") return { state: opened.state };
    const first = await adapter.read(page);
    if (!first.length) return { state: "unrecognised" };
    const filled = await fillForm(session, adapter, first, input.answer);
    const cv = resumeField(filled.fields);
    const resumeAttached = cv !== undefined && input.resume !== null
      && await adapter.attachResume(page, cv, input.resume).catch(() => false);
    const preset = await presetValues(session, adapter, filled.fields, filled.answers);
    const answers = { ...filled.answers };
    for (const [key, value] of Object.entries(preset)) answers[key] = { value, source: { kind: "form" } };
    const target = page.locator("#application-form");
    let screenshot = await target.screenshot({ type: "jpeg", quality: 72, animations: "disabled" });
    if (screenshot.length > maxScreenshot) screenshot = await target.screenshot({ type: "jpeg", quality: 30, animations: "disabled" });
    if (screenshot.length > maxScreenshot) screenshot = await page.screenshot({ type: "jpeg", quality: 50 });
    return {
      state: "filled", adapter: adapter.version, fields: filled.fields, answers, notTaken: filled.notTaken,
      openHash: formHash(adapter.version, first), filledHash: formHash(adapter.version, filled.fields),
      captcha: opened.captcha || session.captchaRequested, resumeAttached, screenshot,
    };
  });
}

export type SubmitResult =
  | { state: "submitted"; confirmation: string }
  /** Nothing was sent. The person can still apply on the employer's page. */
  | { state: "not_sent"; reason: "captcha" | "login" | "form_changed" | "posting_closed" | "unknown_form" | "unreachable" | "refused" }
  /** The request left, and no clear answer came back. */
  | { state: "unknown" };

/** The provider answered that it did not take the application. Anything vaguer counts as unknown. */
const refusals = new Set([400, 401, 403, 404, 410, 411, 412, 413, 415, 422, 428, 429]);

/** Repeats the approved fill on a fresh page and presses submit once. */
export async function submitForm({ posting, signal, settings = {} }: VisitTarget, approved: {
  adapter: string; openHash: string; filledHash: string; answers: Record<string, AnswerValue>; resume: ResumeFile | null;
}): Promise<SubmitResult> {
  const adapter = adapterFor(posting);
  if (adapter.version !== approved.adapter) return { state: "not_sent", reason: "form_changed" };
  let sent = () => false;
  try {
    return await withFormSession(adapter.policy(posting), signal, settings, async (session): Promise<SubmitResult> => {
      const { page } = session;
      sent = () => session.submission.sent;
      const stop = (reason: Extract<SubmitResult, { state: "not_sent" }>["reason"]): SubmitResult => ({ state: "not_sent", reason });
      const opened = await openForm(session, adapter, posting);
      if (opened.state !== "form") {
        return stop(opened.state === "closed" ? "posting_closed" : opened.state === "unrecognised" ? "unknown_form" : opened.state);
      }
      if (opened.captcha) return stop("captcha");
      const first = await adapter.read(page);
      if (formHash(adapter.version, first) !== approved.openHash) return stop("form_changed");
      // A question without an approved answer was reviewed as blank.
      const blank = ({ kind }: FormField): AnswerValue => kind === "multiselect" || kind === "checkboxes" ? [] : "";
      const filled = await fillForm(session, adapter, first, (fields) => Promise.resolve(Object.fromEntries(fields
        .map((field) => [field.key, {
          value: Object.hasOwn(approved.answers, field.key) ? approved.answers[field.key]! : blank(field), source: { kind: "person" as const },
        }]))));
      if (filled.notTaken.length || formHash(adapter.version, filled.fields) !== approved.filledHash) return stop("form_changed");

      const cv = resumeField(filled.fields);
      /** Every value on the page has to be one the person approved, and nothing required may be blank. */
      const matchesApproval = async () => {
        for (const field of filled.fields) {
          if (field.kind === "unknown") { if (field.required) return false; continue; }
          if (field.kind === "file") { if (field.required && field !== cv) return false; continue; }
          const shown = await adapter.current(page, field);
          const expected = Object.hasOwn(approved.answers, field.key) ? approved.answers[field.key]! : "";
          if (isEmpty(expected) ? !isEmpty(shown) || field.required : !sameAnswer(field, shown, expected)) return false;
        }
        return true;
      };
      // Checked before the CV leaves, and again after, because a form may react to the file.
      if (!await matchesApproval()) return stop("form_changed");
      if (session.captchaRequested) return stop("captcha");
      if (cv) {
        if (!approved.resume) return stop("form_changed");
        // From here on, the provider's file storage is reachable.
        session.mode = "submitting";
        if (!await adapter.attachResume(page, cv, approved.resume)) return stop("form_changed");
        if (!await matchesApproval()) return stop("form_changed");
      }
      if (session.captchaRequested || signal.aborted) return stop(session.captchaRequested ? "captcha" : "unreachable");
      session.mode = "submitting";
      await adapter.submit(page);
      const began = Date.now();
      while (Date.now() - began < 60_000) {
        const confirmation = await adapter.confirmation(page, posting).catch(() => null);
        if (confirmation && session.submission.sent) return { state: "submitted", confirmation };
        const { sent: left, status } = session.submission;
        if (left && status !== null && refusals.has(status)) return stop("refused");
        // The page's own checks stopped it, or it asked for a bot check: no request was made.
        if (!left && (session.captchaRequested || Date.now() - began > 12_000)) {
          session.mode = "closed";
          return stop(session.captchaRequested ? "captcha" : "refused");
        }
        // The connection broke before an answer came. It may or may not have arrived.
        if (left && status === null && session.submission.lost) break;
        await page.waitForTimeout(400);
      }
      return { state: "unknown" };
    });
  } catch {
    return sent() ? { state: "unknown" } : { state: "not_sent", reason: "unreachable" };
  }
}
