"use client";

import { useEffect, useRef, useState } from "react";

import { Actions, Button, Checkbox, Notice, TextArea, TextField } from "@/app/ui";
import { cvFactKinds, factLabels, maxFactLength, type CvFactInput } from "@/server/research/fact-rules";
import type { CandidateFact } from "@/server/research/facts";

import { cvTextMaxCharacters, readCvText } from "../onboarding/cv-intake";
import { saveSuggestedFacts, suggestFactsFromCv } from "./actions";
import { openSavedCv, type SavedCv } from "./saved-cv";
import { shareableText, type ShareableText } from "./shareable-text";

export const summaryClass = "flex min-h-11 w-fit cursor-pointer items-center text-sm font-medium text-primary";
export const count = (facts: number) => `${facts} ${facts === 1 ? "fact" : "facts"}`;
const lost = "Could not reach Karera. Check your connection and try again.";

type Row = CvFactInput & { ticked: boolean; original: string };
type Found = { rows: Row[]; known: number; cut: boolean };

/**
 * Reads a CV once with AI and lets the person choose what to keep. It takes the
 * text that was just read, or the CV saved in the account, or pasted text.
 */
export function SuggestFacts({ cv, text = "", personName, canSuggest, startsOpen, onSaved, onEmpty }: {
  cv: SavedCv | null; text?: string; personName: string; canSuggest: boolean;
  /** Without a file and without facts, pasting is the way in. */
  startsOpen: boolean;
  onSaved: (facts: CandidateFact[], saved: number) => void;
  /** There is nothing to choose from, so typing a fact is the next step. */
  onEmpty: () => void;
}) {
  const [pasted, setPasted] = useState("");
  const [pasteOpen, setPasteOpen] = useState(startsOpen && !cv && !text);
  const [shown, setShown] = useState<{ from: string; result: ShareableText } | null>(null);
  const [busy, setBusy] = useState<"" | "reading" | "saving">("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const choosing = found !== null;
  useEffect(() => { if (choosing) title.current?.focus(); }, [choosing]);

  const own = pasted.trim();
  const from = own ? "pasted:" + own : text ? "read" : cv ? "saved:" + cv.id : "";

  async function shareable(): Promise<ShareableText> {
    if (shown?.from === from) return shown.result;
    const source = own || text || (cv ? await readCvText(await openSavedCv(cv)) : "");
    const result = shareableText(source, personName);
    if (alive.current) setShown({ from, result });
    return result;
  }

  function failed(message: string) {
    setError(message);
    onEmpty();
  }

  async function show() {
    try { await shareable(); } catch (reason) { setPasteOpen(true); failed(reason instanceof Error ? reason.message : lost); }
  }

  async function suggest() {
    if (busy) return;
    setBusy("reading");
    setError("");
    setNote("");
    try {
      let source: ShareableText;
      try {
        source = await shareable();
        if (!source.text) throw new Error("There is no text about your work left to read. Paste the part about your work.");
      } catch (reason) {
        setPasteOpen(true);
        failed(reason instanceof Error ? reason.message : lost);
        return;
      }
      const result = await suggestFactsFromCv({ text: source.text, decision: "share-selected-text-once" });
      if (!alive.current) return;
      if (!result.ok) failed(result.message);
      else if (result.facts.length) setFound({ rows: result.facts.map((fact) => ({ ...fact, ticked: true, original: fact.text })), known: result.known, cut: source.cut });
      else if (result.known) setNote("You have already saved every fact Karera found in this text.");
      else failed("Karera found no facts about work, projects, skills or education in this text. Paste the part about your work, or add facts yourself.");
    } catch {
      if (alive.current) failed(lost);
    } finally {
      if (alive.current) setBusy("");
    }
  }

  async function save(rows: Row[]) {
    if (busy) return;
    setBusy("saving");
    setError("");
    try {
      const result = await saveSuggestedFacts(rows.map(({ ticked: _ticked, original, ...fact }) => ({ ...fact, text: fact.text.trim(), suggested: original })));
      if (!alive.current) return;
      if (result.ok) {
        setFound(null);
        setPasted("");
        onSaved(result.facts, rows.length);
      } else setError(result.message);
    } catch {
      if (alive.current) setError(lost);
    } finally {
      if (alive.current) setBusy("");
    }
  }

  if (found) {
    const change = (index: number, next: Partial<Row>) => setFound({ ...found, rows: found.rows.map((row, at) => at === index ? { ...row, ...next } : row) });
    const chosen = found.rows.filter((row) => row.ticked && row.text.trim());
    return <form className="grid gap-4" data-slot="suggested-facts" onSubmit={(event) => { event.preventDefault(); void save(chosen); }}>
      <div data-slot="suggested-intro">
        <h3 ref={title} tabIndex={-1} className="m-0 text-base font-semibold" data-slot="suggested-title">Karera found {count(found.rows.length)}</h3>
        <p className="m-0 text-sm text-muted-foreground" data-slot="suggested-help">Untick or change anything that is not right. Nothing is saved yet.
          {found.known > 0 && ` ${count(found.known)} you saved before ${found.known === 1 ? "is" : "are"} left out.`}
          {found.cut && " Your CV is long, so only its first part was read. Paste another part to get facts from it."}</p>
      </div>
      {cvFactKinds.map((kind) => {
        const rows = found.rows.flatMap((row, index) => row.kind === kind ? [{ row, index }] : []);
        return rows.length > 0 && <fieldset key={kind} disabled={busy === "saving"} className="m-0 min-w-0 border-0 p-0" data-slot="suggested-group">
          <legend className="p-0 text-sm font-medium text-muted-foreground" data-slot="suggested-kind">{factLabels[kind]}</legend>
          <ul className="m-0 list-none divide-y divide-border p-0" data-slot="suggested-list">
            {rows.map(({ row, index }) => <SuggestedFact key={index} row={row} onChange={(next) => change(index, next)} />)}
          </ul>
        </fieldset>;
      })}
      {error && <Notice tone="danger" live>{error}</Notice>}
      <Actions>
        <Button type="submit" variant="primary" pending={busy === "saving"} pendingLabel="Saving…" disabled={!chosen.length}>Save {count(chosen.length)}</Button>
        <Button variant="quiet" disabled={busy === "saving"} onClick={() => { setFound(null); setError(""); }}>Keep none</Button>
      </Actions>
    </form>;
  }

  if (!canSuggest) return <Notice tone="neutral">Reading a CV with AI is not set up here. You can add facts yourself.</Notice>;
  return <div className="grid gap-3" data-slot="suggest-facts">
    {from ? <>
      <p className="m-0" data-slot="suggest-notice">When you press this button, the text of your CV goes to Together AI once, without the name, contact details and links that Karera can recognise.</p>
      <Actions><Button variant="primary" pending={busy === "reading"} pendingLabel="Reading your CV…" onClick={() => void suggest()}>
        {own ? "Suggest facts from this text" : "Suggest facts from my CV"}
      </Button></Actions>
    </> : <p className="m-0" data-slot="suggest-notice">Save your CV file or paste its text, and Karera can read it once and suggest facts.</p>}
    {busy === "reading" && <Notice tone="neutral" live>This can take up to a minute. You check every fact before it is saved.</Notice>}
    {error && <Notice tone="danger" live>{error}</Notice>}
    {note && <Notice tone="neutral" live>{note}</Notice>}
    <div data-slot="suggest-more">
      {from && <details key={from} data-slot="suggest-sent" onToggle={(event) => { if (event.currentTarget.open) void show(); }}>
        <summary className={summaryClass} data-slot="suggest-summary">See what is sent</summary>
        {shown?.from === from ? <>
          <TextArea label="Text for Together AI" readOnly rows={10} value={shown.result.text} spellCheck={false}
            hint={shown.result.cut ? "Your CV is long, so only this first part is sent." : "Only this text is sent."} />
        </> : !error && <p className="m-0 text-sm text-muted-foreground" data-slot="suggest-loading" role="status">Opening your CV…</p>}
      </details>}
      <details open={pasteOpen} data-slot="suggest-paste" onToggle={(event) => setPasteOpen(event.currentTarget.open)}>
        <summary className={summaryClass} data-slot="suggest-summary">{cv || text ? "Paste text instead" : "Paste the text of your CV"}</summary>
        <TextArea label="CV text" rows={6} autoComplete="off" maxLength={cvTextMaxCharacters} value={pasted} disabled={busy !== ""} onChange={(event) => setPasted(event.target.value)} />
      </details>
    </div>
  </div>;
}

function SuggestedFact({ row, onChange }: { row: Row; onChange: (next: Partial<Row>) => void }) {
  const [editing, setEditing] = useState(false);
  const item = useRef<HTMLLIElement>(null);
  function toggle() {
    setEditing(!editing);
    // The field and the button take each other's place.
    requestAnimationFrame(() => item.current?.querySelector<HTMLElement>(editing ? "[data-edit]" : "input[type=text]")?.focus());
  }
  return <li ref={item} className="py-1.5" data-slot="suggested-fact">
    {editing
      ? <div className="grid gap-2 py-2" data-slot="suggested-edit">
        <TextField label="Change this fact" value={row.text} maxLength={maxFactLength} onChange={(event) => onChange({ text: event.target.value, ticked: true })}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); toggle(); } }} />
        <Actions><Button onClick={toggle}>Done</Button></Actions>
      </div>
      : <Checkbox label={row.text} checked={row.ticked} onChange={(event) => onChange({ ticked: event.target.checked })} />}
    <div className="ml-7.5 flex flex-wrap items-start gap-x-4" data-slot="suggested-more">
      {!editing && <button type="button" data-edit="" data-slot="suggested-change" aria-label={"Edit: " + row.text} className={summaryClass + " min-w-11 text-left"} onClick={toggle}>Edit</button>}
      {row.quote && <details className="min-w-0 open:basis-full" data-slot="suggested-source">
        <summary className={summaryClass} data-slot="suggest-summary">In your CV</summary>
        <blockquote className="m-0 mb-2 border-l-2 border-border pl-3 text-sm text-muted-foreground wrap-anywhere" data-slot="suggested-quote">{row.quote}</blockquote>
      </details>}
    </div>
  </li>;
}
