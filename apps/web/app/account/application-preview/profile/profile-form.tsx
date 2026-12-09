"use client";

import { useActionState, useState } from "react";

import { blankDraft, applicationFields, type ApplicationDraft, type ApplicationFieldKey } from "../greenhouse/answers";
import styles from "../greenhouse/greenhouse.module.css";
import { saveApplicationContact, type ProfileActionState } from "./actions";

const initial: ProfileActionState = { status: "idle", message: "" };
const keys = Object.keys(applicationFields) as ApplicationFieldKey[];

export function ProfileForm({ approvedContact }: { approvedContact: ApplicationDraft | null }) {
  const [draft, setDraft] = useState<ApplicationDraft>(approvedContact ?? blankDraft);
  const [state, action, pending] = useActionState(saveApplicationContact, initial);

  return (
    <form action={action} className={styles.details} aria-labelledby="profile-contact-fields">
      <div className={styles.sectionHeader}>
        <div>
          <h2 id="profile-contact-fields">Reusable application details</h2>
          <p id="profile-contact-help">Only enter the details you want Karera to suggest. Blank fields stay unanswered. Use public HTTPS links without tracking parameters. Keep your availability date and employer current. For education, use the institution and major for one completed bachelor’s degree, not a degree in progress. Leave the employer blank if you do not currently have one.</p>
        </div>
      </div>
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
