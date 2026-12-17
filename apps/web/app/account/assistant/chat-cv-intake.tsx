"use client";

import { useId, useState } from "react";
import { CvAiExtractionReview, type CvFactCitation } from "../application-preview/profile/cv/ai-extraction-review";
import { blankCvFacts, cvFactFields, cvFactKeys, type CvFactDraft } from "../application-preview/profile/cv/facts";
import styles from "./assistant.module.css";

type Fact = { value: string; citation: CvFactCitation };

export function ChatCvIntake({ text, onRemove }: { text: string; onRemove: () => void }) {
  const heading = useId();
  const [selected, setSelected] = useState<Partial<Record<keyof CvFactDraft, Fact>>>({});
  const [approved, setApproved] = useState(false);
  const current: CvFactDraft = {
    role: selected.role?.value ?? blankCvFacts.role,
    skills: selected.skills?.value ?? blankCvFacts.skills,
    project: selected.project?.value ?? blankCvFacts.project,
  };

  return <section className={styles.chatCvIntake} aria-labelledby={heading}>
    <h3 id={heading}>Review your CV in this chat</h3>
    <p>The file stays in this tab. Review an excerpt before choosing whether to share it with Together AI.</p>
    <button type="button" className={styles.subtleButton} onClick={onRemove}>Remove CV from this chat</button>
    <div hidden={approved}>
      <CvAiExtractionReview disabled={false} initialSource={text} current={current} onClearSource={onRemove}
        onSelect={(field, value, citation) => {
          setSelected(previous => ({ ...previous, [field]: { value, citation } }));
        }} />
    </div>
    {Object.keys(selected).length > 0 && <section className={styles.chatCvFacts} aria-label="Selected CV facts">
      <h4>{approved ? "Approved CV facts for this tab" : "Review the facts to use in this tab"}</h4>
      <ul>
        {cvFactKeys.flatMap(field => {
          const fact = selected[field];
          return fact ? [<li key={field}>
            <strong>{cvFactFields[field].label}:</strong> {fact.value}
            <details>
              <summary>Show source excerpt</summary>
              <blockquote>{fact.citation.quote}</blockquote>
            </details>
            {!approved && <button type="button" className={styles.subtleButton} onClick={() => {
              setSelected(previous => {
                const changed = { ...previous };
                delete changed[field];
                return changed;
              });
            }}>Remove {cvFactFields[field].label.toLowerCase()}</button>}
          </li>] : [];
        })}
      </ul>
      {approved ? <>
        <p role="status">Approved for this tab only. Not saved to your profile or used in job ranking yet.</p>
        <button type="button" className={styles.subtleButton} onClick={() => setApproved(false)}>Edit selected facts</button>
      </> : <button type="button" className={styles.subtleButton} onClick={() => setApproved(true)}>Approve facts for this tab</button>}
    </section>}
  </section>;
}
