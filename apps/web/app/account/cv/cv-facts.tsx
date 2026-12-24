"use client";

import { useRef, useState, type FormEvent } from "react";

import { Actions, Button, Notice, TextField, useToast } from "@/app/ui";
import { cvFactKinds, factLabels, maxFactLength } from "@/server/research/fact-rules";
import type { CandidateFact } from "@/server/research/facts";

import { addOwnFact, editSavedFact, removeSavedFact, type FactsResult } from "./actions";
import type { SavedCv } from "./saved-cv";
import { count, SuggestFacts, summaryClass } from "./suggest-facts";

const lost: FactsResult = { ok: false, message: "Could not reach Karera. Check your connection and try again." };

type CvFactsProps = {
  initial: CandidateFact[]; cv: SavedCv | null; personName: string; canSuggest: boolean;
  /** CV text that was read on this page a moment ago. */
  text?: string;
  /** Leaves out the list of saved facts, for the first run. */
  brief?: boolean;
  onSaved?: () => void;
};

/** What Karera may say about the person: suggestions from the CV, the saved facts, and a way to add one by hand. */
export function CvFacts({ initial, cv, text, personName, canSuggest, brief = false, onSaved }: CvFactsProps) {
  const [facts, setFacts] = useState(initial);
  const [done, setDone] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const toast = useToast();

  function saved(next: CandidateFact[], number: number) {
    setFacts(next);
    setDone(number);
    onSaved?.();
    toast({ message: `${count(number)} saved.` });
    requestAnimationFrame(() => heading.current?.focus());
  }

  const add = <AddFact open={addOpen} onOpen={setAddOpen} onChange={(next) => { setFacts(next); onSaved?.(); }} />;
  if (brief && done) return <Notice tone="success" live title={`${count(done)} saved`}>Karera uses them to rank jobs and to write your emails and form answers. Change them any time in Settings.</Notice>;
  return <div className="grid gap-5" data-slot="cv-facts">
    <SuggestFacts cv={cv} text={text} personName={personName} canSuggest={canSuggest} startsOpen={!initial.length} onSaved={saved} onEmpty={() => setAddOpen(true)} />
    {!brief && facts.length > 0 && <div data-slot="saved-facts">
      <h3 ref={heading} tabIndex={-1} className="m-0 text-base font-semibold" data-slot="saved-title">Saved facts ({facts.length})</h3>
      {[...cvFactKinds, null].map((kind) => {
        const rows = facts.filter((fact) => kind ? fact.kind === kind : !cvFactKinds.some((known) => known === fact.kind));
        const label = kind ? factLabels[kind] : "Added by you";
        return rows.length > 0 && <div key={label} className="mt-3" data-slot="saved-group">
          <p className="m-0 text-sm font-medium text-muted-foreground" data-slot="saved-kind">{label}</p>
          <ul className="m-0 list-none divide-y divide-border p-0" data-slot="saved-list" aria-label={label}>
            {rows.map((fact) => <SavedFact key={fact.id} fact={fact} onChange={setFacts} onGone={() => heading.current?.focus()} />)}
          </ul>
        </div>;
      })}
    </div>}
    {add}
  </div>;
}

function SavedFact({ fact, onChange, onGone }: { fact: CandidateFact; onChange: (facts: CandidateFact[]) => void; onGone: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "edit" | "remove">("");
  const [error, setError] = useState("");

  async function run(kind: "edit" | "remove", work: Promise<FactsResult>) {
    if (busy) return;
    setBusy(kind);
    setError("");
    const result = await work.catch(() => lost);
    setBusy("");
    if (!result.ok) { setError(result.message); return; }
    onGone();
    setText(null);
    onChange(result.facts);
  }

  return <li className="py-1.5" data-slot="saved-fact">
    {text === null ? <div className="flex flex-wrap items-center justify-between gap-x-4" data-slot="saved-row">
      <span className="min-w-0 flex-[1_1_16rem] py-1.5 wrap-anywhere" data-slot="saved-text">{fact.text}</span>
      <Actions>
        <Button variant="quiet" disabled={busy !== ""} aria-label={"Edit: " + fact.text} onClick={() => { setError(""); setText(fact.text); }}>Edit</Button>
        <Button variant="quiet" pending={busy === "remove"} pendingLabel="Removing…" aria-label={"Remove: " + fact.text}
          onClick={() => void run("remove", removeSavedFact(fact.id))}>Remove</Button>
      </Actions>
    </div> : <form className="grid gap-2 py-2" data-slot="saved-edit" onSubmit={(event) => { event.preventDefault(); void run("edit", editSavedFact(fact.id, text)); }}>
      <TextField label="Change this fact" value={text} maxLength={maxFactLength} required autoFocus onChange={(event) => setText(event.target.value)}
        hint={fact.quote ? `In your CV: “${fact.quote}”` : undefined} />
      <Actions>
        <Button type="submit" pending={busy === "edit"} pendingLabel="Saving…">Save fact</Button>
        <Button variant="quiet" disabled={busy !== ""} onClick={() => { setText(null); setError(""); }}>Cancel</Button>
      </Actions>
    </form>}
    {error && <Notice tone="danger" live>{error}</Notice>}
  </li>;
}

function AddFact({ open, onOpen, onChange }: { open: boolean; onOpen: (open: boolean) => void; onChange: (facts: CandidateFact[]) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "danger" | "success"; message: string } | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setResult(null);
    const answer = await addOwnFact(text).catch(() => lost);
    setBusy(false);
    if (!answer.ok) { setResult({ tone: "danger", message: answer.message }); return; }
    setText("");
    setResult({ tone: "success", message: "Fact saved." });
    onChange(answer.facts);
  }

  return <details open={open} data-slot="add-fact" onToggle={(event) => onOpen(event.currentTarget.open)}>
    <summary className={summaryClass} data-slot="suggest-summary">Add a fact yourself</summary>
    <form className="grid gap-3" data-slot="add-fact-form" onSubmit={(event) => void add(event)}>
      <TextField label="Fact about your work" hint="One true sentence, such as “I built a course project that tracks bus times in Python”." value={text}
        minLength={8} maxLength={maxFactLength} required onChange={(event) => setText(event.target.value)} />
      <Actions><Button type="submit" pending={busy} pendingLabel="Saving…">Add fact</Button></Actions>
      {result && <Notice tone={result.tone} live>{result.message}</Notice>}
    </form>
  </details>;
}
