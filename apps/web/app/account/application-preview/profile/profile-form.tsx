"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId, useState, type FormEvent } from "react";

import { useToast } from "@/app/ui";

import { submitKeepingFields } from "../../submit-keeping-fields";
import { blankDraft, applicationFields, type ApplicationFieldKey } from "../greenhouse/answers";
import type { ApprovedApplicationContact } from "./contact-schema";
import { saveApplicationContact, type ProfileActionState } from "./actions";
import { cvFileAccept } from "../../onboarding/cv-intake";
import { readContactSuggestions } from "./cv-contact";
import styles from "./profile-form.module.css";

type ProfileDraft = ApprovedApplicationContact["contact"];
const initial: ProfileActionState = { status: "idle", message: "" };
const contact = ["firstName", "lastName", "email", "phone"] as const;
const work = ["preferredName", "city", "residenceCountry", "earliestStartDate", "currentEmployer", "linkedinUrl", "githubUrl", "portfolioUrl"] as const;
const education = ["bachelorUniversity", "bachelorMajor", "bachelorGraduationYear"] as const;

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

  function fields(keys: readonly ApplicationFieldKey[], help: string) {
    return keys.map(key => {
      const field = applicationFields[key];
      return (
        <label className={styles.field} key={key}>
          <span>{field.label}</span>
          <input aria-describedby={help} autoComplete="off" disabled={pending || reading} maxLength={field.maxLength}
            name={key} type={field.type} value={draft[key] ?? ""}
            inputMode={key === "bachelorGraduationYear" ? "numeric" : undefined}
            onChange={event => {
              const { value } = event.target;
              setDraft(current => ({ ...current, [key]: value }));
            }} />
        </label>
      );
    });
  }

  return (
    <form action={action} onSubmit={submitKeepingFields(action)} className={styles.form} aria-labelledby={`${id}-title`} onInvalidCapture={revealInvalidField}>
      <header className={styles.intro}>
        <h3 id={`${id}-title`}>Contact, work and education</h3>
        <p>Leave blank anything you do not want Karera to use.</p>
      </header>

      <div className={styles.importer}>
        <label>
          <span>Fill blank contact fields from a CV</span>
          <input type="file" accept={cvFileAccept} disabled={pending || reading}
            aria-describedby={id + "-import"} onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importContacts(file);
            }} />
        </label>
        <p id={id + "-import"} className={styles.hint}>PDF, DOCX or TXT. Your file stays in this browser.</p>
        <div role="status" className={styles.hint}>{notice}</div>
      </div>

      <fieldset className={styles.contact} aria-describedby={description.contact}>
        <legend>Contact details</legend>
        <p className={styles.hint} id={description.contact}>Use the details you’d want to put on an application. Your sign-in details aren’t copied here.</p>
        <div className={styles.fields}>{fields(contact, description.contact)}</div>
      </fieldset>

      <details className={styles.group} open={hasWork || Boolean(draft.linkedinUrl)}>
        <summary>Work and links</summary>
        <p className={styles.hint} id={description.work}>Use current facts, not desired locations or employers. Greenhouse forms can match USA, UK or UAE to a full country name when only one option matches. Leave employer blank if you don’t have one. Use public HTTPS links without tracking parameters.</p>
        <div className={styles.fields}>{fields(work, description.work)}</div>
      </details>

      <details className={styles.group} open={hasEducation}>
        <summary>Education</summary>
        <p className={styles.hint} id={description.education}>
          {allowExpectedYear
            ? "Still studying? Leave the completed bachelor’s fields blank. You can approve an expected year instead. It is only suggested on supported Midas forms that offer the exact year, and never counts as a completed degree."
            : <>Only enter education for a completed bachelor’s degree.{approvedContact?.expectedBachelorGraduationYear && " Saving here will clear your previous graduation forecast."}</>}
        </p>
        <div className={styles.fields}>
          {fields(education, description.education)}
          {allowExpectedYear && <label className={styles.field}>
            <span>Expected bachelor’s graduation year (in progress)</span>
            <input name="expectedBachelorGraduationYear" type="text" inputMode="numeric"
              autoComplete="off" disabled={pending || reading} maxLength={4} aria-describedby={description.education}
              placeholder="YYYY" value={draft.expectedBachelorGraduationYear ?? ""}
              onChange={event => {
                const { value } = event.target;
                setDraft(current => ({ ...current, expectedBachelorGraduationYear: value }));
              }} />
          </label>}
        </div>
      </details>

      <div className={styles.finish}>
        <label className={styles.approval}>
          <input key={revision} name="consent" type="checkbox" value="approve-contact-reuse" disabled={pending || reading} />
          <span>Let Karera reuse these details when it prepares my applications.</span>
        </label>
        <p className={styles.hint}>Saving does not send anything to an employer.</p>
        {state.status === "error" && !pending && <p className={styles.error} role="alert">{state.message}</p>}
        <div className={styles.actions}>
          <button className={styles.save} type="submit" disabled={pending || reading}>
            {pending ? "Saving…" : "Approve and save details"}
          </button>
          {approvedContact && <a className={styles.removeLink} href="#withdraw-details">Stop reusing saved details</a>}
        </div>
      </div>
    </form>
  );
}

