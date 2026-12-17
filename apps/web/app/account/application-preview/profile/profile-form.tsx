"use client";

import { useActionState, useId, useState, type FormEvent } from "react";

import { blankDraft, applicationFields, type ApplicationFieldKey } from "../greenhouse/answers";
import type { ApprovedApplicationContact } from "./contact-schema";
import { saveApplicationContact, type ProfileActionState } from "./actions";
import styles from "./profile-form.module.css";

type ProfileDraft = ApprovedApplicationContact["contact"];
const initial: ProfileActionState = { status: "idle", message: "" };
const contact = ["firstName", "lastName", "email", "phone"] as const;
const work = ["residenceCountry", "earliestStartDate", "currentEmployer", "portfolioUrl", "linkedinUrl"] as const;
const education = ["bachelorUniversity", "bachelorMajor", "bachelorGraduationYear"] as const;

function revealInvalidField(event: FormEvent<HTMLFormElement>) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const group = event.target.closest("details");
  if (group) group.open = true;
}

export function ProfileForm({ approvedContact, allowExpectedYear }: { approvedContact: ProfileDraft | null; allowExpectedYear: boolean }) {
  const [draft, setDraft] = useState<ProfileDraft>(approvedContact ?? blankDraft);
  const [state, action, pending] = useActionState(saveApplicationContact, initial);
  const id = useId();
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
          <input aria-describedby={help} autoComplete="off" disabled={pending} maxLength={field.maxLength}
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
    <form action={action} className={styles.form} aria-labelledby={`${id}-title`} onInvalidCapture={revealInvalidField}>
      <header className={styles.intro}>
        <h2 id={`${id}-title`}>Application facts</h2>
        <p>These facts are for application previews, not your job-search preferences. Leave anything you don’t want reused blank.</p>
      </header>

      <fieldset className={styles.contact} aria-describedby={description.contact}>
        <legend>Contact details</legend>
        <p className={styles.hint} id={description.contact}>Use the details you’d want to put on an application. Your sign-in details aren’t copied here.</p>
        <div className={styles.fields}>{fields(contact, description.contact)}</div>
      </fieldset>

      <details className={styles.group} open={hasWork}>
        <summary>Work and links</summary>
        <p className={styles.hint} id={description.work}>Use current facts, not desired locations or employers. Greenhouse previews can match USA, UK or UAE to a full country name when only one option matches. Leave employer blank if you don’t have one. Use public HTTPS links without tracking parameters.</p>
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
              autoComplete="off" disabled={pending} maxLength={4} aria-describedby={description.education}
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
          <input name="consent" type="checkbox" value="approve-contact-reuse" disabled={pending} />
          <span>Allow Karera to reuse these details inside my application previews.</span>
        </label>
        <p className={styles.hint}>Saving does not fill or submit an employer’s form.</p>
        {state.message && <p className={state.status === "error" ? styles.error : styles.status}
          role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
        <div className={styles.actions}>
          <button className={styles.save} type="submit" disabled={pending}>
            {pending ? "Saving…" : "Approve and save details"}
          </button>
          {approvedContact && <a className={styles.removeLink} href="#withdraw-details">Stop reusing saved details</a>}
        </div>
      </div>
    </form>
  );
}
