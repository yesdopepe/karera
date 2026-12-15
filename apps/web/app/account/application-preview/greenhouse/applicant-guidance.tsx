"use client";

import { useEffect, useRef, useState } from "react";
import { CopyAnswer } from "../copy-answer";
import { applicantPromptMaxLength, confirmApplicantAnswer, type ApplicantPrompt } from "./applicant-prompts";
import styles from "./greenhouse.module.css";

export function ApplicantGuidance({ prompts, outsideCount, officialUrl }: {
  prompts: readonly ApplicantPrompt[];
  outsideCount: number;
  officialUrl: string;
}) {
  const [decisions, setDecisions] = useState<Record<string, string | null>>({});
  const [candidate, setCandidate] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const current = prompts.find(prompt => prompt.id === editing)
    ?? prompts.find(prompt => !Object.hasOwn(decisions, prompt.id));
  const confirmed = prompts.filter(prompt => typeof decisions[prompt.id] === "string");
  const skipped = prompts.filter(prompt => decisions[prompt.id] === null);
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
    setDecisions(previous => ({ ...previous, [current.id]: answer }));
    setCandidate("");
    setEditing(null);
  }

  return <section id="greenhouse-required-guidance" className={styles.details} aria-labelledby="required-guidance-heading">
    <h2 id="required-guidance-heading">Karera needs your answers</h2>
    {prompts.length > 0 && <p>
      Answer or skip one question at a time. Confirmed answers stay in this page only and are cleared on reload.
      Karera does not send them to the employer or save them to your profile.
    </p>}
    <p role="status" ref={summary} tabIndex={-1}>{confirmed.length > 0 ? `${confirmed.length} answered by you · ` : ""}
      {current ? "One question at a time" : prompts.length ? "No more guided questions" : "Review the required questions below"}</p>
    {current && <fieldset key={current.id} ref={destination} tabIndex={-1} className={styles.plainFieldset}>
      <legend>{current.label}</legend>
      {current.kind === "yes-no" ? <div className={styles.answer}>
        {["Yes", "No"].map(option => <label key={option}>
          <input type="radio" name="applicant-guidance-choice" checked={candidate === option} onChange={() => setCandidate(option)} /> {option}
        </label>)}
      </div> : <label className={styles.detailsLabel}>Your answer
        <input value={candidate} onChange={event => setCandidate(event.currentTarget.value)}
          type="text" maxLength={applicantPromptMaxLength} autoComplete="off" />
      </label>}
      <div className={styles.answer}>
        <button className={styles.clear} type="button" disabled={!valid}
          onClick={() => { if (valid) decide(valid); }}>Confirm answer</button>
        <button className={styles.clear} type="button" onClick={() => decide(null)}>Skip for now</button>
      </div>
    </fieldset>}
    {confirmed.length > 0 && <ul>{confirmed.map(prompt => <li key={prompt.id}>
      <strong>{prompt.label}</strong>
      <p>{decisions[prompt.id]}</p>
      <CopyAnswer key={decisions[prompt.id]} label={prompt.label} value={decisions[prompt.id]!} />
      <button className={styles.clear} type="button" onClick={() => {
        setEditing(prompt.id);
        setCandidate(decisions[prompt.id]!);
      }}>Change answer</button>
    </li>)}</ul>}
    {skipped.length > 0 && <p><button className={styles.clear} type="button" onClick={() => {
      setEditing(skipped[0].id);
      setCandidate("");
    }}>Return to a skipped question</button></p>}
    {outsideCount + skipped.length > 0 && <p>
      Review other required items below or <a href={officialUrl} target="_blank" rel="noopener noreferrer">open the official application (new tab)</a>.
      Karera will not guess or submit anything.
    </p>}
  </section>;
}
