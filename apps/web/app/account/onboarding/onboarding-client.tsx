"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type RefObject } from "react";

import { Actions, Button, Checkbox, ConfirmDialog, DescriptionList, LinkButton, Notice, PageHeader, Section } from "@/app/ui";

import { CvFacts } from "../cv/cv-facts";
import type { SavedCv } from "../cv/saved-cv";
import { submitKeepingFields } from "../submit-keeping-fields";
import { removeSearchPreferences, saveSearchPreferences, type SearchPreferencesActionState } from "./actions";
import { suggestFromCv } from "./cv-intake";
import { CvPicker } from "./cv-picker";
import { jobsHref } from "./jobs-href";
import styles from "./onboarding.module.css";
import { applyCv, countFilled, startDraft } from "./preference-draft";
import { PreferenceFields, workModeLabel } from "./preference-fields";
import { blankSearchPreferences, type SearchPreferences } from "./preferences";
import { canStoreCv, storeFirstCv } from "./save-cv";

const idle: SearchPreferencesActionState = { status: "idle", message: "" };

/** A dropped connection must leave the form and what was typed on screen, not open the error page. */
async function answered(request: Promise<SearchPreferencesActionState>): Promise<SearchPreferencesActionState> {
  try {
    return await request;
  } catch {
    return { status: "error", message: "Could not reach Karera. Check your connection and try again." };
  }
}

type Step = "cv" | "review" | "done";
type CvStorage = "not-asked" | "saved" | "failed";

/** First run: read a CV if there is one, check what to search for, then go to results. */
export function FirstRun({ existing, canSaveCv, savedCv, canSuggest, personName }: {
  existing: SearchPreferences | null; canSaveCv: boolean; savedCv: SavedCv | null; canSuggest: boolean; personName: string;
}) {
  const [step, setStep] = useState<Step>("cv");
  const [draft, setDraft] = useState(() => startDraft(existing ?? blankSearchPreferences));
  const [cv, setCv] = useState<{ file: File | null; text: string; filled: number } | null>(null);
  const [factsSaved, setFactsSaved] = useState(false);
  const [storage, setStorage] = useState<CvStorage>("not-asked");
  const heading = useRef<HTMLDivElement>(null);
  const [saved, save, saving] = useActionState(async (previous: SearchPreferencesActionState, form: FormData) => {
    const keepCv = form.get("keepCv") === "yes";
    form.delete("keepCv");
    const result = await answered(saveSearchPreferences(previous, form));
    if (result.status !== "success") return result;
    if (keepCv && cv?.file) setStorage(await storeFirstCv(cv.file) ? "saved" : "failed");
    setStep("done");
    return result;
  }, idle);

  useFocusOnChange(heading, step);

  function readCv(text: string, file: File | null) {
    const next = applyCv(draft, suggestFromCv(text));
    setDraft(next);
    setCv({ file, text, filled: countFilled(next) });
    setStep("review");
  }

  if (step === "cv") return <div ref={heading} tabIndex={-1} className={styles.flow}>
    <p className={styles.step}>Step 1 of 2</p>
    <PageHeader title="Start with your CV" description="Karera reads it to suggest a role and location. You check both on the next page." />
    <CvPicker onText={readCv} />
    <Actions className={styles.actions}>
      <Button onClick={() => setStep("review")}>{cv ? "Continue" : "Continue without a CV"}</Button>
      <LinkButton href="/account/assistant" variant="quiet">Skip setup</LinkButton>
    </Actions>
  </div>;

  if (step === "review") return <div ref={heading} tabIndex={-1} className={styles.flow}>
    <p className={styles.step}>Step 2 of 2</p>
    <PageHeader title="What are you looking for?" description="Karera uses this to search. Leave a field blank if you are open to anything." />
    {cv && <Notice tone={cv.filled ? "success" : "neutral"}>{cv.filled
      ? "Your CV filled in the fields marked below. Change anything that is wrong."
      : "Your CV did not state a role or location clearly, so nothing was filled in."}</Notice>}
    <form action={save} onSubmit={submitKeepingFields(save)} className={styles.form}>
      <PreferenceFields draft={draft} onChange={setDraft} disabled={saving} />
      {canSaveCv && cv?.file && canStoreCv(cv.file) && <Checkbox name="keepCv" value="yes" label={`Keep ${cv.file.name} in my account`}
        hint="Karera can then attach it to applications you approve. You can delete it in Settings." />}
      {saved.status === "error" && !saving && <Notice tone="danger" live>{saved.message}</Notice>}
      <Actions>
        <Button type="submit" variant="primary" pending={saving} pendingLabel="Saving…">Save and continue</Button>
        <Button variant="quiet" disabled={saving} onClick={() => setStep("cv")}>Back</Button>
      </Actions>
    </form>
  </div>;

  return <div ref={heading} tabIndex={-1} className={styles.flow}>
    <PageHeader title="You are ready to search" description="Your preferences are saved. Change them any time in Settings." />
    {storage === "failed" && <Notice tone="warning" title="Your CV file was not saved"
      action={<LinkButton href="/account/settings/profile">Add it in Settings</LinkButton>}>Your search preferences were saved.</Notice>}
    <PreferenceSummary preferences={draft.values} cvSaved={storage === "saved"} />
    {(cv || savedCv) && <Section id="cv-facts" title="Facts about your work"
      description={canSuggest && "Karera can read your CV once and suggest facts about your work. They make job ranking, emails and form answers better. You choose which ones to keep."}>
      <CvFacts brief initial={[]} cv={savedCv} text={cv?.text} canSuggest={canSuggest} personName={personName} onSaved={() => setFactsSaved(true)} />
    </Section>}
    <Actions className={styles.actions}>
      <LinkButton href={jobsHref(draft.values)} variant={canSuggest && (cv || savedCv) && !factsSaved ? "secondary" : "primary"}>See matching jobs</LinkButton>
      <LinkButton href="/account/settings/profile">Add details for applications</LinkButton>
      <LinkButton href="/account/assistant" variant="quiet">Ask the assistant</LinkButton>
    </Actions>
  </div>;
}

function PreferenceSummary({ preferences, cvSaved }: { preferences: SearchPreferences; cvSaved: boolean }) {
  return <DescriptionList items={[
    { term: "Role", detail: preferences.role || "Any role" },
    { term: "Location", detail: preferences.location || "Any location" },
    { term: "Work arrangement", detail: workModeLabel(preferences.workMode) },
    ...(cvSaved ? [{ term: "CV", detail: "Saved to your account" }] : []),
  ]} />;
}

/** Moves focus to the new step so keyboard and screen reader users follow the change. */
function useFocusOnChange(target: RefObject<HTMLElement | null>, value: string) {
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    target.current?.focus();
    window.scrollTo({ top: 0 });
  }, [target, value]);
}

/** The same preferences, editable later from Settings or next to the chat. */
export function SearchOnboarding({ existing }: { existing: SearchPreferences | null }) {
  const [draft, setDraft] = useState(() => startDraft(existing ?? blankSearchPreferences));
  const [stored, setStored] = useState(existing);
  const [cvNote, setCvNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const cvDetails = useRef<HTMLDetailsElement>(null);
  const [saved, save, saving] = useActionState(async (previous: SearchPreferencesActionState, form: FormData) => {
    setCvNote("");
    const values = draft.values;
    const result = await answered(saveSearchPreferences(previous, form));
    if (result.status === "success") {
      setStored(values);
      setDraft(startDraft(values));
    }
    return result;
  }, idle);
  const [removed, remove, removing] = useActionState(async (previous: SearchPreferencesActionState) => {
    const form = new FormData();
    form.set("confirmation", "REMOVE_SEARCH_PREFERENCES");
    const result = await answered(removeSearchPreferences(previous, form));
    if (result.status === "success") {
      setStored(null);
      setDraft(startDraft(blankSearchPreferences));
      setConfirming(false);
    }
    return result;
  }, idle);
  const busy = saving || removing;
  const changed = JSON.stringify(draft.values) !== JSON.stringify(stored ?? blankSearchPreferences);

  function readCv(text: string) {
    const next = applyCv(draft, suggestFromCv(text));
    setDraft(next);
    if (cvDetails.current) cvDetails.current.open = false;
    setCvNote(countFilled(next) || Object.values(next.offers).some(Boolean)
      ? "Suggestions from your CV are marked below. Save to use them."
      : "Your CV did not state a role or location clearly, so nothing changed.");
  }

  return <section className={styles.settings} aria-labelledby="search-preferences-title">
    <h2 id="search-preferences-title" className={styles.title}>Job preferences</h2>
    <p className={styles.lead}>Karera starts each job search from these. Saving does not contact anyone.</p>
    <details ref={cvDetails} className={styles.fromCv}>
      <summary>Fill from a CV</summary>
      <CvPicker label="Choose a CV" disabled={busy} onText={readCv} />
    </details>
    {cvNote && <Notice tone="neutral" live>{cvNote}</Notice>}
    <form action={save} onSubmit={submitKeepingFields(save)} className={styles.form}>
      <PreferenceFields draft={draft} onChange={setDraft} disabled={busy} />
      {saved.status === "error" && !busy && <Notice tone="danger" live>{saved.message}</Notice>}
      {saved.status === "success" && stored && !busy && !changed && <Notice tone="success" live>Preferences saved.</Notice>}
      {removed.status === "success" && !stored && !busy && !changed && <Notice tone="success" live>Preferences removed.</Notice>}
      <Actions>
        <Button type="submit" variant="primary" pending={saving} pendingLabel="Saving…">Save preferences</Button>
        {stored && <LinkButton href={jobsHref(stored)}>See matching jobs</LinkButton>}
        {stored && <Button variant="quiet" disabled={busy} onClick={() => setConfirming(true)}>Remove</Button>}
      </Actions>
    </form>
    <ConfirmDialog open={confirming} onCancel={() => setConfirming(false)} onConfirm={() => startTransition(remove)}
      title="Remove your job preferences?" description="Karera forgets the saved role, location and work arrangement. Your applications and messages stay."
      confirmLabel="Remove preferences" pendingLabel="Removing…" tone="danger" pending={removing}
      error={removed.status === "error" && !removing ? removed.message : undefined} />
  </section>;
}
