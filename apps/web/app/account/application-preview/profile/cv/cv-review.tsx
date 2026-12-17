"use client";

import { useActionState, useState } from "react";

import styles from "../../greenhouse/greenhouse.module.css";
import { approveCvFacts, type CvActionState } from "./actions";
import { blankCvFacts, cvFactFields, cvFactKeys, cvTextLimit, extractCvFactDraft, type CvFactDraft } from "./facts";

const initial: CvActionState = { status: "idle", message: "" };

export function CvReview({ saved, embedded = false }: { saved: CvFactDraft | null; embedded?: boolean }) {
  const [raw, setRaw] = useState("");
  const [review, setReview] = useState<CvFactDraft>(saved ?? blankCvFacts);
  const [approved, setApproved] = useState(false);
  const [scanMessage, setScanMessage] = useState("");
  const [state, action, pending] = useActionState(approveCvFacts.bind(null, embedded), initial);

  function extract() {
    const { facts, ambiguous } = extractCvFactDraft(raw);
    setReview(facts);
    setRaw("");
    setApproved(false);
    const count = cvFactKeys.filter((key) => facts[key]).length;
    setScanMessage(count
      ? `${count} possible ${count === 1 ? "fact" : "facts"} found. Review and edit below before approving.${ambiguous.length ? " Conflicting repeated labels were left blank." : ""}`
      : "No unambiguous labelled entries found. Enter your work facts below, or try a shorter labelled excerpt.");
  }

  return (
    <>
      <section className={styles.details} aria-labelledby="cv-paste-heading">
        <h2 id="cv-paste-heading">1. Paste a CV excerpt</h2>
        <p id="cv-paste-help">{embedded
          ? <>Use lines like <code>Role: Data analyst</code> or <code>Project: Built a dashboard</code>. Only the facts you approve are saved.</>
          : <>This runs only in this browser tab. Use lines such as <code>Role: Data Analyst</code>, <code>Skills: SQL, Python</code> and <code>Project: Built a sample dashboard</code>. Unclear or unlabeled lines are omitted. You can also skip this step and enter facts yourself.</>}</p>
        <label className={styles.detailsLabel}>
          CV text (stays in this tab)
          <textarea
            aria-describedby="cv-paste-help"
            autoComplete="off"
            maxLength={cvTextLimit}
            onChange={(event) => setRaw(event.target.value)}
            rows={embedded ? 3 : 6}
            spellCheck={false}
            value={raw}
          />
        </label>
        <button className={styles.clear} type="button" disabled={pending || !raw.trim()} onClick={extract}>Extract possible facts</button>
        {scanMessage && <p role="status">{scanMessage}</p>}
      </section>
      {/*
        The pasted textarea lives outside this form, has no name, and is cleared
        after extraction. Only the three reviewed field values and opt-in submit.
      */}
      <form className={styles.details} action={action} aria-labelledby="cv-review-heading">
        <h2 id="cv-review-heading">2. Review the facts to reuse</h2>
        <p id="cv-review-help">Correct or remove anything you don’t want saved. Keep only work facts. Do not enter contact details, identity numbers, or sensitive information.</p>
        <fieldset className={styles.plainFieldset} disabled={pending}>
          <div className={styles.cvInputs}>
            {cvFactKeys.map((key) => (
              <label className={styles.detailsLabel} key={key}>
                {cvFactFields[key].label}
                <input
                  aria-describedby="cv-review-help"
                  autoComplete="off"
                  maxLength={cvFactFields[key].limit}
                  name={key}
                  type="text"
                  value={review[key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    setReview((current) => ({ ...current, [key]: value }));
                    setApproved(false);
                  }}
                />
              </label>
            ))}
          </div>
          <p>
            <label><input checked={approved} name="approval" type="checkbox" value="reuse-reviewed-work-facts" onChange={(event) => setApproved(event.target.checked)} /> Allow Karera to save these reviewed facts and reuse them inside my application previews.</label>
          </p>
          <button className={styles.clear} type="submit">{pending ? "Saving…" : "Approve and save work facts"}</button>
        </fieldset>
        {state.message && <p role={state.status === "saved" ? "status" : "alert"}>{state.message}</p>}
      </form>
    </>
  );
}
