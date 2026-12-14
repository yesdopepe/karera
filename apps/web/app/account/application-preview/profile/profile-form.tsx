"use client";

import { useActionState, useState } from "react";

import { blankDraft, applicationFields, type ApplicationFieldKey } from "../greenhouse/answers";
import type { ApprovedApplicationContact } from "./contact-schema";
import styles from "../greenhouse/greenhouse.module.css";
import { saveApplicationContact, type ProfileActionState } from "./actions";

type ProfileDraft = ApprovedApplicationContact["contact"];
const initial: ProfileActionState = { status: "idle", message: "" };
const keys = Object.keys(applicationFields) as ApplicationFieldKey[];

export function ProfileForm({ approvedContact, allowExpectedYear }: { approvedContact: ProfileDraft | null; allowExpectedYear: boolean }) {
  const [draft, setDraft] = useState<ProfileDraft>(approvedContact ?? blankDraft);
  const [state, action, pending] = useActionState(saveApplicationContact, initial);

  return (
    <form action={action} className={styles.details} aria-labelledby="profile-contact-fields">
      <div className={styles.sectionHeader}>
        <div>
          <h2 id="profile-contact-fields">Reusable application details</h2>
          <p id="profile-contact-help">Only enter the details you want Karera to suggest. Blank fields stay unanswered. Use public HTTPS links without tracking parameters. Keep your availability date and employer current. Leave the employer blank if you do not currently have one.</p>
        </div>
      </div>
      {allowExpectedYear ? <p id="education-help">Still studying? Leave the three completed bachelor’s fields blank. You can approve an expected year instead. Karera only suggests it when a supported Midas form offers that exact year and the year has not passed. It never counts as a completed degree.</p>
        : <p>Only enter education for a completed bachelor’s degree.{approvedContact?.expectedBachelorGraduationYear
          ? " Saving here will clear your previous graduation forecast." : ""}</p>}
      <div className={styles.inputs}>
        {keys.map((key) => {
          const field = applicationFields[key];
          return (
            <label key={key}>
              {field.label}
              <input
                aria-describedby="profile-contact-help"
                autoComplete="off"
                maxLength={field.maxLength}
                name={key}
                onChange={(event) => {
                  const value = event.target.value;
                  setDraft((current) => ({ ...current, [key]: value }));
                }}
                type={field.type}
                value={draft[key] ?? ""}
              />
            </label>
          );
        })}
        {allowExpectedYear && <label>
          Expected bachelor’s graduation year (in progress)
          <input name="expectedBachelorGraduationYear" type="text" inputMode="numeric"
            autoComplete="off" maxLength={4} aria-describedby="education-help"
            placeholder="Expected year (YYYY)" value={draft.expectedBachelorGraduationYear ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setDraft((current) => ({ ...current, expectedBachelorGraduationYear: value }));
            }} />
        </label>}
      </div>
      <p>
        <label><input name="consent" type="checkbox" value="approve-contact-reuse" /> Allow Karera to reuse these details inside my application previews.</label>
      </p>
      <button className={styles.clear} type="submit" disabled={pending}>
        {pending ? "Saving…" : "Approve and save details"}
      </button>
      {state.message && <p role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
    </form>
  );
}
