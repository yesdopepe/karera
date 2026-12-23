"use client";

import type { ReactNode } from "react";

import { Button, Select, TextField } from "@/app/ui";

import styles from "./onboarding.module.css";
import { acceptOffer, editDraft, type PreferenceDraft, type PreferenceKey } from "./preference-draft";
import type { SearchPreferences } from "./preferences";

export const workModes = [
  { value: "any", label: "Any arrangement" },
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "On-site" },
] as const;

export const workModeLabel = (mode: SearchPreferences["workMode"]) => workModes.find((item) => item.value === mode)?.label ?? mode;

export function PreferenceFields({ draft, onChange, disabled }: {
  draft: PreferenceDraft;
  onChange: (draft: PreferenceDraft) => void;
  disabled: boolean;
}) {
  const hint = (key: PreferenceKey, fallback: string) => {
    const reason = draft.reasons[key];
    return reason ? `From your CV, ${reason}` : fallback;
  };
  function offer(key: PreferenceKey, text: ReactNode) {
    return draft.offers[key] !== undefined && <Button variant="quiet" className={styles.offer} disabled={disabled}
      onClick={() => onChange(acceptOffer(draft, key))}>Use “{text}” from your CV</Button>;
  }
  return <>
    <div>
      <TextField id="search-preference-role" label="Role" name="role" optional hint={hint("role", "A job title or keyword, such as “data engineer”.")}
        maxLength={80} autoComplete="off" readOnly={disabled} value={draft.values.role}
        onChange={(event) => onChange(editDraft(draft, "role", event.target.value))} />
      {offer("role", draft.offers.role)}
    </div>
    <div>
      <TextField label="Location" name="location" optional hint={hint("location", "A city or country where you can work.")}
        maxLength={80} autoComplete="off" readOnly={disabled} value={draft.values.location}
        onChange={(event) => onChange(editDraft(draft, "location", event.target.value))} />
      {offer("location", draft.offers.location)}
    </div>
    <div>
      <Select label="Work arrangement" name="workMode" options={workModes} hint={draft.reasons.workMode && `From your CV, ${draft.reasons.workMode}`}
        value={draft.values.workMode} onChange={(event) => {
          const mode = workModes.find((item) => item.value === event.target.value);
          if (mode && !disabled) onChange(editDraft(draft, "workMode", mode.value));
        }} />
      {draft.offers.workMode && offer("workMode", workModeLabel(draft.offers.workMode))}
    </div>
  </>;
}
