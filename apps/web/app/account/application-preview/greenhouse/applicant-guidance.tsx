"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { RegisterActiveApplication } from "../../assistant/active-application-context";
import { InlineReviewCard, useInlineReview } from "../../assistant/inline-review";
import { CopyAnswer } from "../copy-answer";
import { reviewCountLabel } from "../review-count-label";
import { applicantPromptMaxLength, confirmApplicantAnswer, type ApplicantPrompt } from "./applicant-prompts";
import styles from "./greenhouse.module.css";

type Decisions = Record<string, string | null>;

const ApplicantReviewContext = createContext<{
  decisions: Decisions;
  recordDecision: (id: string, answer: string | null) => void;
  resetReview: () => void;
  revision: number;
} | null>(null);

export function ApplicantReviewSession({ children }: { children: ReactNode }) {
  const [decisions, setDecisions] = useState<Decisions>({});
  const [revision, setRevision] = useState(0);
  return <ApplicantReviewContext.Provider value={{
    decisions,
    revision,
    resetReview() {
      setDecisions({});
      setRevision(value => value + 1);
    },
    recordDecision(id, answer) {
      setDecisions(previous => ({ ...previous, [id]: answer }));
    },
  }}>{children}</ApplicantReviewContext.Provider>;
}

export function useApplicantReview() {
  const session = useContext(ApplicantReviewContext);
  if (!session) throw new Error("Applicant review requires a page-local session");
  return session;
}

export function ApplicantReviewProgress({ ready, requiredOutstanding, unverified, required, activeJob }: {
  ready: number; requiredOutstanding: number; unverified: number; required: number;
  activeJob?: { scope: string; title: string; partial: boolean };
}) {
  const { decisions } = useApplicantReview();
  const confirmed = Object.values(decisions).filter(answer => typeof answer === "string").length;
  const outstanding = requiredOutstanding - confirmed;
  return <>
    {activeJob && <RegisterActiveApplication scope={activeJob.scope} title={activeJob.title}
      progress={{ ready, required, confirmed, outstanding, unverified, partial: activeJob.partial }} />}
    <p role="status">
    {ready} auto-filled from your approved profile · {confirmed} confirmed by you for this review · {outstanding} required {outstanding === 1 ? "question still needs" : "questions still need"} your answer
    {unverified ? ` · ${reviewCountLabel(unverified, "requirement")} to verify on Greenhouse` : ""}
    </p>
  </>;
}

export function GuidedQuestionStatus({ id }: { id: string }) {
  const { decisions } = useApplicantReview();
  const decision = decisions[id];
  return <span className={styles.manual}>
    {typeof decision === "string" ? "Confirmed by you" : decision === null ? "Skipped in review" : "Needs your answer"}
  </span>;
}

export function GuidedQuestionNote({ id }: { id: string }) {
  const { decisions } = useApplicantReview();
  return <p><a href="#greenhouse-required-guidance">See guided review above</a>
    {typeof decisions[id] === "string" ? " · Copy your answer from there to the employer’s form." : ""}
  </p>;
}

type GuidanceProps = {
  prompts: readonly ApplicantPrompt[];
  outsideCount: number;
  officialUrl: string;
  compact?: boolean;
  title?: string;
};

export function ApplicantGuidance(props: GuidanceProps) {
  const { revision } = useApplicantReview();
  return <ApplicantGuidanceQuestions key={revision} {...props} />;
}

function ApplicantGuidanceQuestions({ prompts, outsideCount, officialUrl, compact, title }: GuidanceProps) {
  const inline = useInlineReview()?.inline === true;
  const choiceName = useId();
  const { decisions, recordDecision } = useApplicantReview();
  const [candidate, setCandidate] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [lastSkipped, setLastSkipped] = useState<string | null>(null);
  const current = prompts.find(prompt => prompt.id === editing)
    ?? prompts.find(prompt => !Object.hasOwn(decisions, prompt.id));
  const confirmed = prompts.filter(prompt => typeof decisions[prompt.id] === "string");
  const skipped = prompts.filter(prompt => decisions[prompt.id] === null);
  // Re-skipping a question must not block access to the others. Keep the
  // cursor by prompt ID so confirming an answer cannot shift it by index.
  const nextSkipped = skipped[skipped.findIndex(prompt => prompt.id === lastSkipped) + 1] ?? skipped[0];
  const destination = useRef<HTMLFieldSetElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const previousQuestion = useRef(current?.id);
  useEffect(() => {
    if (previousQuestion.current === current?.id) return;
    previousQuestion.current = current?.id;
    (destination.current ?? summary.current)?.focus();
  }, [current?.id]);
  const valid = current && confirmApplicantAnswer(current.kind, candidate);

  function decide(answer: string | null) {
    if (!current) return;
    if (answer === null) setLastSkipped(current.id);
    recordDecision(current.id, answer);
    setCandidate("");
    setEditing(null);
  }

  const question = current && <fieldset key={current.id} ref={destination} tabIndex={-1} className={styles.plainFieldset}>
      <legend>{current.label}</legend>
      {current.kind === "yes-no" ? <div className={styles.answer}>
        {["Yes", "No"].map(option => <label key={option}>
          <input type="radio" name={choiceName} checked={candidate === option} onChange={() => setCandidate(option)} /> {option}
        </label>)}
      </div> : <label className={styles.detailsLabel}>Your answer
        <input value={candidate} onChange={event => setCandidate(event.currentTarget.value)}
          type="text" maxLength={applicantPromptMaxLength} autoComplete="off" />
      </label>}
      <div className={styles.answer}>
        <button className={inline ? `${styles.clear} ${styles.inlineConfirm}` : styles.clear} type="button" disabled={!valid}
          onClick={() => { if (valid) decide(valid); }}>Confirm answer</button>
        <button className={styles.clear} type="button" onClick={() => decide(null)}>Skip for now</button>
      </div>
    </fieldset>;
  const history = <>
    {confirmed.length > 0 && <ul>{confirmed.map(prompt => <li key={prompt.id}>
      <strong>{prompt.label}</strong>
      <p>{decisions[prompt.id]}</p>
      <CopyAnswer key={decisions[prompt.id]} label={prompt.label} value={decisions[prompt.id]!} />
      <button className={styles.clear} type="button" onClick={() => {
        setEditing(prompt.id);
        setCandidate(decisions[prompt.id]!);
      }}>Change answer</button>
    </li>)}</ul>}
    {nextSkipped && <p><button className={styles.clear} type="button" onClick={() => {
      setEditing(nextSkipped.id);
      setCandidate("");
    }}>Return to a skipped question</button></p>}
  </>;

  if (inline) return <InlineReviewCard title={title}>
    <div className={styles.inlineGuidance}>
      <p>Answers stay in this review. Nothing is sent or saved to your profile.</p>
      <p className={current ? styles.srOnly : undefined} ref={summary} tabIndex={-1}>
        {current ? "One required question" : prompts.length ? "No more guided questions" : "No supported questions to answer here."}
      </p>
      {question}
      {(confirmed.length > 0 || skipped.length > 0) && <details>
        <summary>{confirmed.length} confirmed · {skipped.length} skipped</summary>
        {history}
      </details>}
      {!current && outsideCount > 0 && <p>Check the full review for other required items.</p>}
      <p><a href={officialUrl} target="_blank" rel="noopener noreferrer">Continue on Greenhouse (new tab)</a><br />
        Review and submit on the employer’s site.</p>
    </div>
  </InlineReviewCard>;

  if (outsideCount + prompts.length === 0) return null;
  return <section id="greenhouse-required-guidance" className={styles.details} aria-labelledby="required-guidance-heading">
    <h2 id="required-guidance-heading">Karera needs your answers</h2>
    {prompts.length > 0 && (compact
      ? <p>Answers stay in this review only and clear when you recheck, close, or reload.</p>
      : <p>Answer or skip one question at a time. Confirmed answers stay in this review only and clear when you recheck, close, or reload it.
        Karera does not send them to the employer or save them to your profile.</p>)}
    <p className={compact && current ? styles.srOnly : undefined} ref={summary} tabIndex={-1}>
      {current ? "One question at a time" : prompts.length ? "No more guided questions" : "Review the required questions below"}</p>
    {question}
    {history}
    {outsideCount + skipped.length > 0 && <p>
      Review other required items below or <a href={officialUrl} target="_blank" rel="noopener noreferrer">open the official application (new tab)</a>.
      {!compact && " Karera will not guess or submit anything."}
    </p>}
  </section>;
}
