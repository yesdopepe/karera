"use client";

import { useActionState, useEffect, useId, useRef, useState, type ChangeEvent } from "react";

import { Actions, Button, Checkbox, Notice, TextArea, TextField } from "@/app/ui";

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

function destination(kind: string, field: string): keyof CvFactDraft | null {
  if (kind === "experience" && field === "role") return "role";
  if (kind === "project" && field === "contribution") return "project";
  if (kind === "skill" && field === "name") return "skills";
  return null;
}

export function CvAiExtractionReview({ disabled, current, onSelect }: {
  disabled: boolean;
  current: CvFactDraft;
  onSelect: (field: keyof CvFactDraft, value: string) => void;
}) {
  const id = useId();
  const readVersion = useRef(0);
  const localText = useRef<HTMLTextAreaElement>(null);
  const [source, setSource] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [consent, setConsent] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [reading, setReading] = useState(false);
  const [localError, setLocalError] = useState("");
  const [state, action, pending] = useActionState(prepareCvAiReview, initial);
  const busy = disabled || pending || reading;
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

  return <div className="grid gap-4" data-slot="cv-suggestions">
    <TextField type="file" label="Read facts from a CV" accept={cvFileAccept} disabled={busy} onChange={(event) => void readFile(event)}
      hint="The file is read in this browser and is not uploaded. You can also paste text below." />
    {reading && <p className="m-0 text-sm text-muted-foreground" data-slot="cv-reading" role="status">Reading your CV…</p>}
    {source && <>
      <TextArea ref={localText} readOnly value={source} disabled={busy} rows={6} spellCheck={false} label="Text of your CV"
        hint="Only you see this. Select the lines about your work, then use them." />
      <Actions>
        <Button disabled={busy} onClick={selectExcerpt}>Use selected text</Button>
        <Button variant="quiet" disabled={busy} onClick={() => { setSource(""); editExcerpt(""); }}>Clear</Button>
      </Actions>
    </>}
    <form action={action} onSubmit={() => setShowResult(true)}>
      <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0" data-slot="cv-excerpt" disabled={busy}>
        <TextArea id={id + "-excerpt"} name="excerpt" autoComplete="off" rows={4} maxLength={max} value={excerpt} spellCheck={false}
          onChange={(event) => editExcerpt(event.target.value)} label="Text to send to Together AI" hint="Remove personal details you do not want to share." />
        <Checkbox name="decision" value="share-selected-text-once" required checked={consent} onChange={(event) => setConsent(event.target.checked)}
          label="Send only this text to Together AI, once. Nothing is saved." />
        <div><Button type="submit" pending={pending} pendingLabel="Reading…" disabled={!consent || !excerpt.trim()}>Suggest facts</Button></div>
      </fieldset>
    </form>
    {localError && <Notice tone="danger" live>{localError}</Notice>}
    {showResult && !pending && state.message && <Notice tone={state.status === "error" ? "danger" : "info"} live>{state.message}</Notice>}
    {showResult && !pending && state.records.length > 0 && <ul className="m-0 grid list-none gap-3 p-0" data-slot="cv-facts" aria-label="Suggested facts">
      {state.records.map(({ recordId, fact }) => {
        const { kind, ...fields } = fact;
        return <li key={recordId} className="rounded-xl border border-border px-4 py-3" data-slot="cv-fact">
          <p className="m-0 text-sm font-medium text-muted-foreground" data-slot="cv-fact-kind">{labels[kind]}</p>
          {(Object.entries(fields) as Array<[string, Cited | undefined]>).map(([field, item]) => {
            if (!item) return null;
            const target = destination(kind, field);
            const chosen = target ? current[target] === item.value : false;
            return <div key={field} className="mt-2 grid gap-1" data-slot="cv-fact-value">
              <p className="m-0" data-slot="cv-fact-text"><span className="font-medium">{labels[field] ?? field}:</span> {item.value}</p>
              <blockquote className="m-0 border-l-2 border-border pl-3 text-sm text-muted-foreground" data-slot="cv-fact-quote">{item.evidence.quote}</blockquote>
              {target && item.value.length <= cvFactFields[target].limit && <div><Button variant="quiet" disabled={disabled || chosen} onClick={() => onSelect(target, item.value)}>
                {chosen ? "Added below" : `${current[target] ? "Replace" : "Use as"} ${cvFactFields[target].label.toLowerCase()}`}
              </Button></div>}
            </div>;
          })}
        </li>;
      })}
    </ul>}
  </div>;
}
