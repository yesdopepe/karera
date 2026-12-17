"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Draft } from "@/server/assistant/application-agent";
import { useInlineApplicationDraftTarget } from "../assistant/inline-review";
import { useRankedApplicationEvidence } from "../assistant/ranked-application-evidence";
import { CopyAnswer } from "./copy-answer";
import styles from "./contextual-panel.module.css";

export type DraftState = { message: string; drafts: Draft[]; clarificationAvailable?: true };
const localAnswerLimit = 1_200;
type LocalAnswer = { text: string; confirmed: boolean };
const labels = { role: "Role", skills: "Skills", project: "Project", currentEmployer: "Employer",
  bachelorMajor: "Major", bachelorUniversity: "University", bachelorGraduationYear: "Graduation year" };

export function ContextualPanel({ questions, jobTitle, postingScope, prepare }: {
  questions: string[];
  jobTitle?: string;
  postingScope?: string;
  prepare: (previous: DraftState, form: FormData) => Promise<DraftState>;
}) {
  const target = useInlineApplicationDraftTarget();
  const { evidence } = useRankedApplicationEvidence();
  const capability = evidence?.scope === postingScope ? evidence?.capability ?? null : null;
  const [result, action, pending] = useActionState(async (previous: DraftState, submitted: FormData) => {
    const decisions = submitted.getAll("share");
    // Keep the proof in memory until the user deliberately submits this
    // consent. It never appears as an input value, URL or saved chat field.
    if (capability && decisions.length === 1 && decisions[0] === "ranked-once") {
      submitted.append("applicationEvidence", capability);
    }
    return prepare(previous, submitted);
  }, { message: "", drafts: [] });

  const [requestedFor, setRequestedFor] = useState<string | null>(null);
  const currentResult = requestedFor === capability;
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const requested = useRef(false);
  const hasResult = !pending && currentResult && result.clarificationAvailable === true;
  const [localAnswers, setLocalAnswers] = useState(() => new Map<string, LocalAnswer>());
  const promptId = useId();
  const answered = new Set(result.drafts.map(draft => draft.question));
  const unanswered = questions.filter(question => !answered.has(question));
  const next = hasResult ? unanswered[0] : undefined;
  const local = (next && localAnswers.get(next)) || { text: "", confirmed: false };

  function updateLocal(text: string, confirmed = false) {
    if (!next) return;
    setLocalAnswers(previous => new Map(previous).set(next, { text: text.slice(0, localAnswerLimit), confirmed }));
  }

  useEffect(() => {
    if (pending || !currentResult || !result.message || !requested.current) return;
    requested.current = false;
    const heading = resultHeading.current;
    const active = document.activeElement;
    if (hasResult && heading?.getClientRects().length &&
        (active === document.body || heading.closest("." + styles.panel)?.contains(active))) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
    }
  }, [currentResult, hasResult, pending, result]);

  const reviewForm = <>
    <ul>{questions.map(q => <li key={q}>{q}</li>)}</ul>
    {(!capability || requestedFor !== capability || pending) ? <form key={capability ?? "saved-facts"} action={action}
      onSubmit={() => { requested.current = true; setRequestedFor(capability); }}>
      <label><input type="checkbox" name="share" value={capability ? "ranked-once" : "once"} required disabled={pending} />
        {capability
          ? "Use the supported CV facts you approved in this tab to answer these questions for this posting. Send them to Together AI for this one draft run."
          : "Send these questions and relevant approved role, skills, project, employer or degree facts to Together AI for this run."}
      </label>
      <button type="submit" disabled={pending}>{pending ? "Checking evidence…" : "Prepare drafts"}</button>
    </form> : <p>This approval can’t be retried here. Run ranking again to get a new permission, or answer here.</p>}
    {!hasResult && <p role="status">{pending ? "Looking up supporting facts…" : currentResult ? result.message : ""}</p>}
  </>;
  const content = hasResult ? <section className={styles.panel} aria-label="Application answer drafts">
    <h3 ref={resultHeading} tabIndex={-1} className={styles.resultHeading}>{result.drafts.length ? "Review draft answers" : "Your answer is needed"}</h3>
    {jobTitle && <p className={styles.resultPosting}>{jobTitle}</p>}
    <p role="status">{result.message}</p>
    {result.drafts.map(draft => <article key={draft.question}>
      <strong>{draft.question}</strong>
      <p>{draft.answer}</p>
      <small>Approved sources · {draft.sources.map(key => labels[key]).join(", ")}</small>
      <CopyAnswer value={draft.answer} label={draft.question} />
    </article>)}
    {next && <section className={styles.clarification} aria-label="Questions still needing your answer">
      <h3>{local.confirmed ? "Your answer for review" : "Can you clarify this employer question?"}</h3>
      <p id={promptId}><strong>{next}</strong></p>
      <p id={promptId + "-privacy"}>This answer stays in this review. Karera won’t save it to your profile or send it to AI or the employer.</p>
      {local.confirmed ? <>
        <p role="status">{local.text}</p>
        <CopyAnswer value={local.text} label={next} />
        <button type="button" onClick={() => updateLocal(local.text)}>Edit answer</button>
      </> : <>
        <label htmlFor={promptId + "-answer"}>Your answer for this review</label>
        <textarea id={promptId + "-answer"} aria-describedby={promptId + " " + promptId + "-privacy"}
          rows={3} maxLength={localAnswerLimit} value={local.text} autoComplete="off"
          onChange={event => updateLocal(event.currentTarget.value)} />
        <button type="button" disabled={!local.text.trim()} onClick={() => updateLocal(local.text.trim(), true)}>Confirm for review</button>
      </>}
    </section>}
    <p><small>Nothing is entered on the employer’s form or submitted.</small></p>
    {!capability && <details><summary>Draft again</summary>{reviewForm}</details>}
  </section> : <details className={styles.panel} open={pending || (currentResult && result.message) ? true : undefined}>
    <summary>Draft answers with approved facts ({questions.length})</summary>
    {reviewForm}
    <small>Review before using a draft. Nothing is entered on the employer’s form or submitted.</small>
  </details>;

  // Move the display, not the action state. Toggling Full review does not
  // regenerate drafts or lose a finished response for this posting.
  return target ? createPortal(content, target) : content;
}
