"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId, useState, type FormEvent } from "react";

import { Button, Checkbox, Notice, TextField, useToast } from "@/app/ui";

import { submitKeepingFields } from "../../submit-keeping-fields";
import { blankDraft, applicationFields, type ApplicationFieldKey } from "../greenhouse/answers";
import type { ApprovedApplicationContact } from "./contact-schema";
import { saveApplicationContact, type ProfileActionState } from "./actions";
import { cvFileAccept } from "../../onboarding/cv-intake";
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

export function ProfileForm({ approvedContact, allowExpectedYear }: { approvedContact: ProfileDraft | null; allowExpectedYear: boolean }) {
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
  const id = useId();
  const busy = pending || reading;

  async function importContacts(file: File) {
    setReading(true);
    setNotice("Reading contacts in this browser…");
    try {
      const suggested = await readContactSuggestions(file);
      const additions = Object.entries(suggested).filter(([key]) => !draft[key as keyof ProfileDraft]?.trim());
      if (!additions.length) {
        setNotice("No new contact details found. You can enter them below.");
        return;
      }
      setDraft({ ...draft, ...Object.fromEntries(additions) });
      setRevision(value => value + 1);
      setNotice("Review the imported details below before saving. Existing entries were preserved.");
    } catch {
      setNotice("Could not read contacts. Try a text-based PDF or DOCX up to 5 MB, or TXT up to 64 KiB.");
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
    <TextField type="file" label="Fill blank contact fields from a CV" accept={cvFileAccept} disabled={busy}
      hint="PDF, DOCX or TXT. The file stays in this browser." onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void importContacts(file);
      }} />
    <p role="status" className="m-0 text-sm text-muted-foreground empty:hidden" data-slot="details-import">{notice}</p>

    <fieldset className="m-0 min-w-0 border-0 p-0" data-slot="details-contact" aria-describedby={description.contact}>
      <legend className="p-0 font-semibold" data-slot="details-legend">Contact details</legend>
      <p className={help} data-slot="details-help" id={description.contact}>Leave blank anything you do not want Karera to use.</p>
      <div className={grid} data-slot="details-fields">{fields(contact, description.contact)}</div>
    </fieldset>

    <details className={group} data-slot="details-group" open={hasWork || Boolean(draft.linkedinUrl)}>
      <summary className={summary} data-slot="details-summary">Work and links</summary>
      <p className={help} data-slot="details-help" id={description.work}>Use where you live and work now, not where you want to. Links must be public and start with https.</p>
      <div className={grid} data-slot="details-fields">{fields(work, description.work)}</div>
    </details>

    <details className={group} data-slot="details-group" open={hasEducation}>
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
