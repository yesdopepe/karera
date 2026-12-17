"use client";

import { useId, useState } from "react";
import { CvAiExtractionReview, type CvFactCitation } from "../application-preview/profile/cv/ai-extraction-review";
import { blankCvFacts, cvFactFields, cvFactKeys, type CvFactDraft } from "../application-preview/profile/cv/facts";
import styles from "./assistant.module.css";
import { ChatJobRanking } from "./chat-job-ranking";

type Fact = { value: string; citation: CvFactCitation };

export function ChatCvIntake({ text, onRemove }: { text: string; onRemove: () => void }) {
  const heading = useId();
  const [selected, setSelected] = useState<Partial<Record<keyof CvFactDraft, Fact>>>({});
  const [approved, setApproved] = useState(false);
  const [proposal, setProposal] = useState<string>();
  const facts = cvFactKeys.flatMap(field => {
    const fact = selected[field];
    return fact ? [fact] : [];
  });
  const rankable = Boolean(proposal) && facts.length > 0 && facts.every(fact => fact.citation.ranking?.proposal === proposal);
  const rankingSelection = rankable ? facts.map(({ citation }) => ({ recordId: citation.recordId, field: citation.ranking!.field })) : [];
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
        onRankingProposal={setProposal} isSelected={(field, value, citation) => {
          const chosen = selected[field];
          return chosen?.value === value && chosen.citation.recordId === citation.recordId &&
            chosen.citation.ranking?.proposal === citation.ranking?.proposal;
        }} onSelect={(field, value, citation) => {
          setSelected(previous => {
            // Keep all choices for this exact review. Leave earlier choices
            // visible rather than silently approving a mix across excerpts.
            return { ...previous, [field]: { value, citation } };
          });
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
        <p role="status">{rankable ? "Approved for this tab only. Not saved to your profile."
          : "Approved for this tab only. Not saved to your profile or used in job ranking yet."}</p>
        {proposal && !rankable && <p>To rank openings, choose the facts again from the same excerpt review.</p>}
        <button type="button" className={styles.subtleButton} onClick={() => setApproved(false)}>Edit selected facts</button>
      </> : <button type="button" className={styles.subtleButton} onClick={() => setApproved(true)}>Approve facts for this tab</button>}
    </section>}
    {approved && proposal && rankable &&
      <ChatJobRanking proposalCapability={proposal} selected={rankingSelection} />}
  </section>;
}
