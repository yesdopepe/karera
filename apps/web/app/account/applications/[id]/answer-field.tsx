"use client";

import { useId, useState } from "react";

import { Button, Checkbox, Select, TextArea, TextField } from "@/app/ui";
import type { ReviewField } from "@/server/applications/view";

import styles from "../applications.module.css";

export type Answer = string | string[];
export type Change = { value: Answer; remember: boolean };

export const readable = (value: Answer | null) => value === null ? "" : Array.isArray(value) ? value.join(", ") : value;
export const takesMany = (field: ReviewField) => field.kind === "multiselect" || field.kind === "checkboxes";
/** A CV or a control Karera cannot read is dealt with on the employer's page. */
export const canAnswer = (field: ReviewField) => field.kind !== "file" && field.kind !== "unknown";

/** Where the answer came from, so nothing on the page looks like Karera made it up. */
export function origin(field: ReviewField): string {
  switch (field.source?.kind) {
    case "profile": return `From your profile: ${field.source.label}.`;
    case "saved": return "From your saved answers.";
    case "draft": return `Drafted by AI from ${field.source.quotes.map(({ label, quote }) => `“${quote.replace(/\.$/, "")}” (${label})`).join(" and ")}. Check that it is true and sounds like you.`;
    case "form": return "The form had this selected already.";
    case "person": return readable(field.value) ? "Your answer." : "You left this blank.";
    case undefined: return "";
  }
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return <Button variant="quiet" aria-label={`Copy answer: ${label}`} onClick={() => {
    navigator.clipboard.writeText(text).then(() => setState("copied"), () => setState("failed"));
  }}><span role="status">{state === "copied" ? "Copied" : state === "failed" ? "Select the text to copy it" : "Copy"}</span></Button>;
}

export function AnswerField({ field, change, disabled, onChange }: {
  field: ReviewField; change: Change | undefined; disabled: boolean; onChange: (change: Change) => void;
}) {
  const id = useId();
  const value = change?.value ?? field.value ?? (takesMany(field) ? [] : "");
  const remember = change?.remember ?? false;
  const set = (next: Answer) => onChange({ value: next, remember });
  const notes = [field.help, field.personal, change ? "Changed. Save to update the preview." : origin(field)].filter(Boolean).join(" ");
  const error = field.notTaken && !change ? "The form did not accept this answer. Try another spelling." : undefined;
  const shared = { label: field.label, hint: notes || undefined, error, optional: !field.required, disabled };
  let control;
  if (takesMany(field)) {
    const chosen = Array.isArray(value) ? value : [];
    const toggle = (option: string, on: boolean) => set((field.options ?? []).filter((item) => item === option ? on : chosen.includes(item)));
    const lone = field.options?.length === 1 && field.options[0] === field.label;
    control = lone
      ? <Checkbox label={field.label + (field.required ? "" : " (optional)")} hint={notes || undefined} disabled={disabled} checked={chosen.includes(field.label)} onChange={(event) => toggle(field.label, event.target.checked)} />
      : <fieldset className={styles.choices} aria-describedby={notes ? id + "-notes" : undefined} disabled={disabled}>
        <legend>{field.label}{!field.required && <span className={styles.optional}> (optional)</span>}</legend>
        {notes && <p id={id + "-notes"} className={styles.notes}>{notes}</p>}
        <div className={styles.options}>{field.options?.map((option) =>
          <Checkbox key={option} label={option} checked={chosen.includes(option)} onChange={(event) => toggle(option, event.target.checked)} />)}</div>
      </fieldset>;
  } else {
    const text = Array.isArray(value) ? "" : value;
    if (field.options) {
      control = <Select {...shared} value={text} onChange={(event) => set(event.target.value)}
        options={[{ value: "", label: field.required ? "Choose an answer" : "No answer" }, ...field.options.map((option) => ({ value: option, label: option }))]} />;
    } else if (field.kind === "textarea") {
      control = <TextArea {...shared} rows={5} value={text} maxLength={field.maxLength} onChange={(event) => set(event.target.value)} />;
    } else {
      control = <TextField {...shared} value={text} maxLength={field.maxLength} autoComplete="off"
        type={field.kind === "email" ? "email" : field.kind === "phone" ? "tel" : field.kind === "url" ? "url" : "text"}
        hint={[field.kind === "lookup" ? "The form searches its own list for this." : "", notes].filter(Boolean).join(" ") || undefined}
        onChange={(event) => set(event.target.value)} />;
    }
  }
  return <div className={styles.answer} data-missing={field.required && !readable(value) || undefined}>
    {control}
    {field.suggestion !== null && !change && <p className={styles.suggestion}>
      <span>You answered this before: “{readable(field.suggestion)}”.</span>{" "}
      <Button variant="quiet" disabled={disabled} aria-label={`Use earlier answer for: ${field.label}`} onClick={() => set(field.suggestion!)}>Use it</Button>
    </p>}
    {change && field.canRemember && readable(change.value) && <Checkbox label="Remember this answer for other applications" checked={remember} disabled={disabled}
      onChange={(event) => onChange({ value: change.value, remember: event.target.checked })} />}
  </div>;
}
