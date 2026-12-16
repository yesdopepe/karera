"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import { removeSearchPreferences, saveSearchPreferences, type SearchPreferencesActionState } from "./actions";
import { cvFileAccept, cvTextMaxCharacters, readCvText, suggestFromCv } from "./cv-intake";
import { blankSearchPreferences, type SearchPreferences } from "./preferences";
import styles from "./onboarding.module.css";

const initial: SearchPreferencesActionState = { status: "idle", message: "" };
type Key = "role" | "location" | "workMode";
type CvNote = { reason: string; earlier?: boolean };
const keys: readonly Key[] = ["role", "location", "workMode"];
const empty = (mode: Key, value: SearchPreferences[Key]) => mode === "workMode" ? value === "any" : value === "";

export function SearchOnboarding({ existing, embedded = false }: { existing: SearchPreferences | null; embedded?: boolean }) {
  const Heading = embedded ? "h2" : "h1";
  const StepHeading = embedded ? "h3" : "h2";
  const returnHref = embedded ? "/account/assistant#career-conversation" : "/account/assistant";
  const [editing, setEditing] = useState(Boolean(existing));
  const [hasSaved, setHasSaved] = useState(Boolean(existing));
  const [reviewedCv, setReviewedCv] = useState(false);
  const [draft, setDraft] = useState<SearchPreferences>(existing ?? blankSearchPreferences);
  const [notes, setNotes] = useState<Partial<Record<Key, CvNote>>>({});
  const [offers, setOffers] = useState<ReturnType<typeof suggestFromCv> | null>(null);
  const [raw, setRaw] = useState("");
  const [reading, setReading] = useState(false);
  const [cvMessage, setCvMessage] = useState("");
  const [cvError, setCvError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const readVersion = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replacement = useRef<HTMLDetailsElement>(null);
  const [saved, saveAction, saving] = useActionState(saveSearchPreferences, initial);
  const [removed, removeAction, removing] = useActionState(removeSearchPreferences, initial);
  const [lastResult, setLastResult] = useState<"save" | "remove">("save");
  const pending = saving || removing;
  const actionState = lastResult === "remove" ? removed : saved;

  useEffect(() => () => { readVersion.current++; }, []);
  useEffect(() => {
    if (!embedded) return;
    const frame = requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [embedded]);
  useEffect(() => {
    if (saved.status === "success") {
      setHasSaved(true);
      setNotes({});
      setOffers(null);
    }
  }, [saved]);
  useEffect(() => {
    if (removed.status === "success") {
      setHasSaved(false);
      setReviewedCv(false);
      setDraft(blankSearchPreferences);
      setNotes({});
      setOffers(null);
      setTouched({});
      setConfirmRemove(false);
      setCvMessage("");
      setCvError("");
    }
  }, [removed]);

  function clearText() {
    readVersion.current++;
    if (fileInput.current) fileInput.current.value = "";
    setReading(false);
    setRaw("");
  }

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    clearText();
    const version = readVersion.current;
    setCvError("");
    setCvMessage("");
    if (!file) return;
    setReading(true);
    try {
      const text = await readCvText(file);
      if (readVersion.current === version) suggest(text);
    } catch (error) {
      if (readVersion.current === version) setCvError(error instanceof Error ? error.message : "Couldn’t read this file. Try again or paste text.");
    } finally {
      if (readVersion.current === version) setReading(false);
    }
  }

  function suggest(text: string) {
    const extracted = suggestFromCv(text);
    const suggested = keys.filter(key => extracted.values[key] !== undefined);
    const fill = suggested.filter(key => notes[key] || (!touched[key] && empty(key, draft[key])));
    const apply = Object.fromEntries(fill.map(key => [key, extracted.values[key]]));
    if (fill.length) setDraft(current => ({ ...current, ...apply }));
    setNotes(current => {
      const earlier = Object.fromEntries(keys.flatMap(key => {
        const previous = current[key];
        return previous ? [[key, { ...previous, earlier: true }]] : [];
      }));
      const latest = Object.fromEntries(fill.map(key => [key, { reason: extracted.reasons[key] ?? "Review this suggestion before saving." }]));
      return { ...earlier, ...latest };
    });
    setOffers(extracted);
    clearText();
    setCvError("");
    if (replacement.current) replacement.current.open = false;
    setReviewedCv(true);
    openReview();
    setCvMessage(suggested.length
      ? "CV suggestions ready to review. The original text was cleared."
      : "No clear suggestions found. The original text was cleared.");
  }

  function openReview() {
    setEditing(true);
    requestAnimationFrame(() => document.getElementById("search-preference-role")?.focus());
  }

  function edit<K extends Key>(key: K, value: SearchPreferences[K]) {
    if (reading) {
      clearText();
      setCvMessage("CV reading stopped. Your edits stay in this review.");
    }
    setDraft(current => ({ ...current, [key]: value }));
    setTouched(current => ({ ...current, [key]: true }));
    setNotes(current => ({ ...current, [key]: undefined }));
    setOffers(current => current ? { ...current, values: { ...current.values, [key]: undefined } } : null);
  }

  function note(key: Key) {
    const offer = offers?.values[key];
    const source = notes[key];
    return source ? <small id={`preference-note-${key}`} className={styles.hint}>
      {source.earlier ? "From earlier CV: " : "From CV: "}{source.reason}
    </small>
      : offer && offer !== draft[key] ? <small className={styles.hint}>
        <button type="button" className={styles.inline} disabled={reading || pending} onClick={() => {
          setDraft(current => ({ ...current, [key]: offer }));
          setNotes(current => ({ ...current, [key]: { reason: offers?.reasons[key] ?? "Review this suggestion before saving." } }));
        }}>Use CV suggestion: {offer}</button>
      </small> : null;
  }

  const cvControls = <>
      <p>Use a file to suggest search preferences. The file stays in your browser.</p>
      <label className={styles.fileChoice}>Choose a CV file
        <input ref={fileInput} type="file" accept={cvFileAccept} aria-describedby="cv-supported-formats" onChange={selectFile} disabled={pending} />
      </label>
      <p className={styles.hint} id="cv-supported-formats">{cvFileAccept.includes(".docx") ? "PDF or DOCX up to 5 MiB. TXT up to 64 KiB." : "PDF up to 5 MiB. TXT up to 64 KiB."} PDF must contain selectable text (up to 12 pages).</p>
      <div className={styles.actions}>
        {!editing && <button type="button" className={styles.inline} onClick={() => {
          clearText(); setCvError(""); setCvMessage(""); openReview();
        }}>Answer manually</button>}
        {!editing && <Link className={styles.secondary} href={returnHref} prefetch={false} onClick={clearText}>Skip for now</Link>}
        {reading && <button type="button" className={styles.inline} onClick={() => {
          clearText(); setCvError(""); setCvMessage("CV file removed.");
        }}>Remove CV file</button>}
      </div>

      <details className={styles.paste} onToggle={(event) => { if (!event.currentTarget.open && raw) clearText(); }}>
        <summary>Paste CV text instead</summary>
        <div className={styles.cvBody}>
          <label className={styles.field}>CV text
            <textarea rows={3} autoComplete="off" value={raw} maxLength={cvTextMaxCharacters}
              onChange={event => {
                const text = event.currentTarget.value;
                clearText(); setCvError(""); setCvMessage(""); setRaw(text);
              }} />
          </label>
          <div className={styles.actions}>
            <button type="button" disabled={!raw.trim() || reading || pending} onClick={() => suggest(raw)}>Suggest preferences</button>
            {raw && <button type="button" className={styles.inline} onClick={() => {
              clearText(); setCvMessage("CV text removed."); setCvError("");
            }}>Clear CV text</button>}
          </div>
        </div>
      </details>
      {reading && <p role="status">Reading the file in this browser…</p>}
      {cvError && <p className={styles.error} role="alert">{cvError}</p>}
  </>;

  return <section className={embedded ? `${styles.content} ${styles.embedded}` : styles.content} aria-labelledby="search-preferences-title">
    <Heading className={styles.title} id="search-preferences-title" ref={title} tabIndex={embedded ? -1 : undefined}>Search preferences</Heading>
    <p className={styles.subtitle}>{editing
      ? "Choose what you want in your next role. Saving does not start a search."
      : "Choose what you want in your next role. You can skip this and start chatting."}</p>

    {!editing && <section className={styles.cv} aria-labelledby="cv-choice">
      <StepHeading id="cv-choice">Start with a CV</StepHeading>
      {cvControls}
    </section>}
    <div role="status" className={styles.status}>{cvMessage}</div>

    {editing && <form action={saveAction} onSubmit={() => {
      setLastResult("save"); clearText(); setCvMessage(""); setCvError("");
    }} className={styles.form}>
      <StepHeading>Review your search preferences</StepHeading>
      <label className={styles.field}>Role or keyword
        <input id="search-preference-role" name="role" value={draft.role} onChange={event => edit("role", event.currentTarget.value)} maxLength={80} disabled={pending}
          aria-describedby={notes.role ? "preference-note-role" : undefined} placeholder="e.g. Data engineer" autoComplete="off" />
      </label>
      {note("role")}
      <label className={styles.field}>Location
        <input name="location" value={draft.location} onChange={event => edit("location", event.currentTarget.value)} maxLength={80} disabled={pending}
          aria-describedby={notes.location ? "preference-note-location" : undefined} placeholder="e.g. Istanbul" autoComplete="off" />
      </label>
      {note("location")}
      <label className={styles.field}>Work arrangement
        <select name="workMode" value={draft.workMode} disabled={pending} aria-describedby={notes.workMode ? "preference-note-workMode" : undefined}
          onChange={event => edit("workMode", event.currentTarget.value as SearchPreferences["workMode"])}>
          <option value="any">Any arrangement</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>
      </label>
      {note("workMode")}
      <div className={styles.actions}>
        <button className={styles.primary} type="submit" disabled={pending}>{saving ? "Saving…" : "Save preferences"}</button>
        <Link className={styles.secondary} href={returnHref} prefetch={false} onClick={clearText}>
          {hasSaved ? "Back to Assistant" : "Skip for now"}
        </Link>
      </div>
      <p className={styles.hint}>Only these preferences are saved.</p>
    </form>}
    {actionState.message && <p className={actionState.status === "error" ? styles.error : styles.status}
      role={actionState.status === "error" ? "alert" : "status"}>{actionState.message}</p>}
    {editing && <details ref={replacement} className={styles.replacement}
      onToggle={event => {
        if (!event.currentTarget.open) {
          if (raw || reading) clearText();
          if (cvError) setCvError("");
        }
      }}>
      <summary>{hasSaved || reviewedCv ? "Use another CV" : "Use a CV"}</summary>
      <div className={styles.cvBody}>{cvControls}</div>
    </details>}
    {hasSaved && <div className={styles.actions}>
      <Link className={styles.secondary} href="/account/assistant?review=leads&prefill=1#career-review" prefetch={false} onClick={clearText}>Use saved preferences in Find jobs</Link>
      {!confirmRemove && <button className={styles.inline} type="button" disabled={pending} onClick={() => setConfirmRemove(true)}>Remove saved preferences</button>}
    </div>}
    {hasSaved && confirmRemove && <form action={removeAction}
      onSubmit={() => { setLastResult("remove"); clearText(); }} className={styles.remove}>
      <p>Remove your saved role, location, and work arrangement?</p>
      <input type="hidden" name="confirmation" value="REMOVE_SEARCH_PREFERENCES" />
      <button type="submit" disabled={pending}>{removing ? "Removing…" : "Remove preferences"}</button>
      <button className={styles.inline} type="button" onClick={() => setConfirmRemove(false)}>Keep preferences</button>
    </form>}
  </section>;
}
