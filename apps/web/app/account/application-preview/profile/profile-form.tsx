"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId, useState, type FormEvent } from "react";

import { Button, Checkbox, Notice, TextField, useToast } from "@/app/ui";

import { submitKeepingFields } from "../../submit-keeping-fields";
import { blankDraft, applicationFields, type ApplicationFieldKey } from "../greenhouse/answers";
import type { ApprovedApplicationContact } from "./contact-schema";
import { saveApplicationContact, type ProfileActionState } from "./actions";
import { openSavedCv, type SavedCv } from "../../cv/saved-cv";
import { readContactSuggestions } from "./cv-contact";

type ProfileDraft = ApprovedApplicationContact["contact"];
const initial: ProfileActionState = { status: "idle", message: "" };
const contact = ["firstName", "lastName", "email", "phone"] as const;
const work = ["preferredName", "city", "residenceCountry", "earliestStartDate", "currentEmployer", "linkedinUrl", "githubUrl", "portfolioUrl"] as const;
const education = ["bachelorUniversity", "bachelorMajor", "bachelorGraduationYear"] as const;

const help = "mt-1 mb-0 text-sm text-muted-foreground";
const grid = "mt-3 grid gap-4 sm:grid-cols-2";
const group = "border-t border-border pt-3";
const summary = "min-h-11 cursor-pointer py-2 font-semibold";

function revealInvalidField(event: FormEvent<HTMLFormElement>) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const group = event.target.closest("details");
  if (group) group.open = true;
}

export function ProfileForm({ approvedContact, allowExpectedYear, cv }: { approvedContact: ProfileDraft | null; allowExpectedYear: boolean; cv: SavedCv | null }) {
  const [draft, setDraft] = useState<ProfileDraft>(approvedContact ?? blankDraft);
  const toast = useToast();
  const [state, action, pending] = useActionState(async (previous: ProfileActionState, form: FormData): Promise<ProfileActionState> => {
    try {
      const result = await saveApplicationContact(previous, form);
      // The saved details replace this form at once, so its own message would never be seen.
      if (result.status === "saved") toast({ message: result.message });
      return result;
    } catch (failure) {
      unstable_rethrow(failure);
      return { status: "error", message: "Could not reach Karera. Check your connection and try again." };
    }
  }, initial);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [filled, setFilled] = useState<readonly string[]>([]);
  const id = useId();
  const busy = pending || reading;

  async function fillFromCv(saved: SavedCv) {
    setReading(true);
    setNotice("Reading your CV in this browser…");
    try {
      const suggested = await readContactSuggestions(await openSavedCv(saved));
      const additions = Object.entries(suggested).filter(([key]) => !draft[key as keyof ProfileDraft]?.trim());
      if (!additions.length) {
        setNotice("Karera found no new details in your CV. You can enter them below.");
        return;
      }
      setDraft({ ...draft, ...Object.fromEntries(additions) });
      setFilled(additions.map(([key]) => key));
      setRevision(value => value + 1);
      setNotice(`Filled in from your CV: ${additions.map(([key]) => applicationFields[key as ApplicationFieldKey].label.toLowerCase()).join(", ")}. Check them, then save.`);
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "Your saved CV could not be read. You can enter the details below.");
    } finally {
      setReading(false);
    }
  }
  const description = {
    contact: `${id}-contact-help`,
    work: `${id}-work-help`,
    education: `${id}-education-help`,
  };
  const hasWork = work.some(key => Boolean(approvedContact?.[key]));
  const hasEducation = education.some(key => Boolean(approvedContact?.[key])) || Boolean(approvedContact?.expectedBachelorGraduationYear);

  function fields(keys: readonly ApplicationFieldKey[], helpId: string) {
    return keys.map(key => {
      const field = applicationFields[key];
      return <TextField key={key} label={field.label} name={key} type={field.type} value={draft[key] ?? ""} aria-describedby={helpId}
        autoComplete="off" disabled={busy} maxLength={field.maxLength} inputMode={key === "bachelorGraduationYear" ? "numeric" : undefined}
        onChange={event => {
          const { value } = event.target;
          setDraft(current => ({ ...current, [key]: value }));
        }} />;
    });
  }

  return <form action={action} onSubmit={submitKeepingFields(action)} className="grid gap-5" data-slot="details-form" onInvalidCapture={revealInvalidField}>
    {cv ? <div className="grid gap-1" data-slot="details-fill">
      <div><Button pending={reading} pendingLabel="Reading your CV…" disabled={pending} onClick={() => void fillFromCv(cv)}>Fill from my saved CV</Button></div>
      <p className="m-0 text-sm text-muted-foreground" data-slot="details-fill-help">Fills empty fields only. Your CV is read in this browser and nothing is saved until you press Save details.</p>
    </div> : <p className="m-0 text-sm text-muted-foreground" data-slot="details-fill-help">Save your CV file on this page, and Karera can fill in the empty fields from it.</p>}
    <p role="status" className="m-0 text-sm text-muted-foreground empty:hidden" data-slot="details-import">{notice}</p>

    <fieldset className="m-0 min-w-0 border-0 p-0" data-slot="details-contact" aria-describedby={description.contact}>
      <legend className="p-0 font-semibold" data-slot="details-legend">Contact details</legend>
      <p className={help} data-slot="details-help" id={description.contact}>Leave blank anything you do not want Karera to use.</p>
      <div className={grid} data-slot="details-fields">{fields(contact, description.contact)}</div>
    </fieldset>

    <details className={group} data-slot="details-group" open={hasWork || work.some((key) => filled.includes(key))}>
      <summary className={summary} data-slot="details-summary">Work and links</summary>
      <p className={help} data-slot="details-help" id={description.work}>Use where you live and work now, not where you want to. Links must be public and start with https.</p>
      <div className={grid} data-slot="details-fields">{fields(work, description.work)}</div>
    </details>

    <details className={group} data-slot="details-group" open={hasEducation || education.some((key) => filled.includes(key))}>
      <summary className={summary} data-slot="details-summary">Education</summary>
      <p className={help} data-slot="details-help" id={description.education}>
        {allowExpectedYear
          ? "Still studying? Leave the completed degree blank and give the year you expect to finish. It is never shown as a completed degree."
          : <>Only enter a completed bachelor’s degree.{approvedContact?.expectedBachelorGraduationYear && " Saving here clears the expected year you saved before."}</>}
      </p>
      <div className={grid} data-slot="details-fields">
        {fields(education, description.education)}
        {allowExpectedYear && <TextField label="Year you expect to finish your bachelor’s degree" name="expectedBachelorGraduationYear" inputMode="numeric"
          autoComplete="off" disabled={busy} maxLength={4} aria-describedby={description.education} placeholder="YYYY" value={draft.expectedBachelorGraduationYear ?? ""}
          onChange={event => {
            const { value } = event.target;
            setDraft(current => ({ ...current, expectedBachelorGraduationYear: value }));
          }} />}
      </div>
    </details>

    <Checkbox key={revision} name="consent" value="approve-contact-reuse" disabled={busy}
      label="Karera may use these details when it prepares my applications." hint="Saving does not send anything to an employer." />
    {state.status === "error" && !pending && <Notice tone="danger" live>{state.message}</Notice>}
    <div><Button type="submit" disabled={reading} pending={pending} pendingLabel="Saving…">Save details</Button></div>
  </form>;
}
