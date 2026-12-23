"use client";

import { useActionState, useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import styles from "../../greenhouse/greenhouse.module.css";
import { cvFileAccept, readCvText } from "../../../onboarding/cv-intake";
import { prepareCvAiReview, type CvAiReviewState } from "./ai-extraction-action";
import { cvFactFields, type CvFactDraft } from "./facts";

const initial: CvAiReviewState = { status: "idle", message: "", records: [] };
const max = 4_000;
const labels: Record<string, string> = {
  experience: "Work experience", education: "Education", project: "Project", skill: "Skill",
  employer: "Employer", role: "Role", contribution: "Contribution", outcome: "Outcome",
  name: "Name", start: "Start", end: "End", institution: "Institution", qualification: "Qualification",
  field: "Field", status: "Status",
};

type Cited = { value: string; evidence: { quote: string } };
export type CvFactCitation = { recordId: string; quote: string; ranking?: { proposal: string; field: string } };
type RankingProposal = { rankingProposal?: string; rankingOptions?: { recordId: string; field: string }[] };

function destination(kind: string, field: string): keyof CvFactDraft | null {
  if (kind === "experience" && field === "role") return "role";
  if (kind === "project" && field === "contribution") return "project";
  if (kind === "skill" && field === "name") return "skills";
  return null;
}

export function CvAiExtractionReview({ disabled, current, onSelect, initialSource, onClearSource, onRankingProposal, isSelected }: {
  disabled: boolean;
  current: CvFactDraft;
  onSelect: (field: keyof CvFactDraft, value: string, citation: CvFactCitation) => void;
  initialSource?: string;
  onClearSource?: () => void;
  onRankingProposal?: (proposal: string | undefined) => void;
  isSelected?: (field: keyof CvFactDraft, value: string, citation: CvFactCitation) => boolean;
}) {
  const id = useId();
  const readVersion = useRef(0);
  const localText = useRef<HTMLTextAreaElement>(null);
  const [source, setSource] = useState(initialSource ?? "");
  const [excerpt, setExcerpt] = useState("");
  const [consent, setConsent] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [reading, setReading] = useState(false);
  const [localError, setLocalError] = useState("");
  const [state, action, pending] = useActionState(prepareCvAiReview, initial);
  const busy = disabled || pending || reading;
  const ranking = state as CvAiReviewState & RankingProposal;
  const proposal = onRankingProposal && showResult && !pending && state.status === "ready" ? ranking.rankingProposal : undefined;
  useEffect(() => { onRankingProposal?.(proposal); }, [onRankingProposal, proposal]);
  useEffect(() => () => { readVersion.current++; }, []);
  // Each run needs its own consent, so clear it once a result arrives.
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    setConsent(false);
  }

  function editExcerpt(text: string) {
    setExcerpt(text);
    setConsent(false);
    setShowResult(false);
    onRankingProposal?.(undefined);
    setLocalError("");
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy) return;
    const version = ++readVersion.current;
    setSource("");
    editExcerpt("");
    setReading(true);
    try {
      const text = await readCvText(file);
      if (readVersion.current === version) setSource(text);
    } catch {
      if (readVersion.current === version) setLocalError("Couldn’t read that file. Try an unlocked DOCX, text-based PDF, or paste an excerpt.");
    } finally {
      if (readVersion.current === version) setReading(false);
    }
  }

  function selectExcerpt() {
    const control = localText.current;
    const text = control?.value.slice(control.selectionStart, control.selectionEnd) ?? "";
    if (!text.trim() || text.length > max) {
      setLocalError("Highlight up to 4,000 characters of relevant professional text first.");
      return;
    }
    editExcerpt(text);
    document.getElementById(id + "-excerpt")?.focus();
  }

  return <section className={styles.details} aria-labelledby={id + "-heading"}>
    <h2 id={id + "-heading"}>1. Review a CV excerpt with AI</h2>
    <p>The file opens only in this browser. Select or paste work, projects, skills or education. Remove personal details you don’t want to share.</p>
    {initialSource === undefined && <label className={styles.detailsLabel}>Import a CV for fact review
      <input type="file" accept={cvFileAccept} disabled={busy} onChange={readFile} />
    </label>}
    {reading && <p role="status">Reading CV in this browser…</p>}
    {source && <>
      <label className={styles.detailsLabel}>Local CV text (not sent)
        <textarea ref={localText} readOnly value={source} disabled={busy} rows={5} spellCheck={false} />
      </label>
      <button type="button" className={styles.clear} disabled={busy} onClick={selectExcerpt}>Use highlighted text</button>{" "}
      <button type="button" className={styles.clear} disabled={busy} onClick={() => {
        if (onClearSource) onClearSource();
        else { setSource(""); editExcerpt(""); }
      }}>Clear imported CV and excerpt</button>
    </>}
    <form action={action} onSubmit={() => { onRankingProposal?.(undefined); setShowResult(true); }}>
      {onRankingProposal && <input type="hidden" name="rankingContext" value="chat" />}
      <fieldset className={styles.plainFieldset} disabled={busy}>
        <label className={styles.detailsLabel}>Exact excerpt Together AI will receive
          <textarea id={id + "-excerpt"} name="excerpt" autoComplete="off" rows={4} maxLength={max} value={excerpt}
            onChange={event => editExcerpt(event.target.value)} spellCheck={false} />
        </label>
        <p><label><input type="checkbox" name="decision" value="share-selected-text-once" required checked={consent}
          onChange={event => setConsent(event.target.checked)} /> Send only this excerpt to Together AI for this run. Do not save any facts.</label></p>
        <button type="submit" className={styles.clear} disabled={!consent || !excerpt.trim()}>
          {pending ? "Checking excerpt…" : "Suggest sourced facts"}
        </button>
      </fieldset>
    </form>
    {localError && <p role="alert">{localError}</p>}
    {pending && <p role="status">Checking excerpt with Together AI…</p>}
    {showResult && !pending && state.message && <p role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
    {showResult && !pending && state.records.map(({ recordId, fact }) => {
      const { kind, ...fields } = fact;
      return <article key={recordId}>
        <h3>{labels[kind]}</h3>
        <dl>{(Object.entries(fields) as Array<[string, Cited | undefined]>).map(([field, item]) => {
          if (!item) return null;
          const target = destination(kind, field);
          const citation: CvFactCitation = { recordId, quote: item.evidence.quote };
          if (proposal && ranking.rankingOptions?.some(option => option.recordId === recordId && option.field === field)) {
            citation.ranking = { proposal, field };
          }
          const alreadySelected = target ? isSelected?.(target, item.value, citation) ?? current[target] === item.value : false;
          return <div key={field}>
            <dt>{labels[field] ?? field}</dt>
            <dd>{item.value}<blockquote>{item.evidence.quote}</blockquote>
              {target && item.value.length <= cvFactFields[target].limit && <button type="button"
                className={styles.clear} disabled={disabled || alreadySelected} onClick={() => onSelect(target, item.value, citation)}>
                {alreadySelected ? "In review below" : current[target] ? "Replace " + cvFactFields[target].label.toLowerCase() + " in review below"
                  : "Use " + cvFactFields[target].label.toLowerCase() + " in review below"}
              </button>}
            </dd>
          </div>;
        })}</dl>
      </article>;
    })}
    {showResult && !pending && state.records.length > 0 && <p>{initialSource === undefined
      ? "Compare each proposed value with its quote. Choosing a value moves it to your review below; only the separate approval saves it."
      : "Compare each proposed value with its quote. Choose only the facts you want to review in this tab."}</p>}
  </section>;
}
