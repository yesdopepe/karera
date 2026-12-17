"use client";

import { useActionState, useState } from "react";

import styles from "../../greenhouse/greenhouse.module.css";
import { CvAiExtractionReview } from "./ai-extraction-review";
import { approveCvFacts, type CvActionState } from "./actions";
import { blankCvFacts, cvFactFields, cvFactKeys, type CvFactDraft } from "./facts";

const initial: CvActionState = { status: "idle", message: "" };

export function CvReview({ saved, embedded = false }: { saved: CvFactDraft | null; embedded?: boolean }) {
  const [review, setReview] = useState<CvFactDraft>(saved ?? blankCvFacts);
  const [approved, setApproved] = useState(false);
  const [showSaveResult, setShowSaveResult] = useState(false);
  const [state, action, pending] = useActionState(approveCvFacts.bind(null, embedded), initial);
  function stage(field: keyof CvFactDraft, value: string) {
    setReview(current => ({ ...current, [field]: value }));
    setApproved(false);
    setShowSaveResult(false);
  }

  return (
    <>
      <CvAiExtractionReview disabled={pending} current={review} onSelect={stage} />
      <form className={styles.details} action={action} aria-labelledby="cv-review-heading" onSubmit={() => setShowSaveResult(true)}>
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
                    setShowSaveResult(false);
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
        {showSaveResult && !pending && state.message && <p role={state.status === "saved" ? "status" : "alert"}>{state.message}</p>}
      </form>
    </>
  );
}
