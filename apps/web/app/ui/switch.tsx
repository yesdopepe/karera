"use client";

import { useId, type ReactNode } from "react";

import styles from "./field.module.css";

/** An on/off setting that takes effect at once. Use Checkbox inside a form that is saved. */
export function Switch({ label, description, checked, onCheckedChange, disabled = false, pending = false }: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  pending?: boolean;
}) {
  const id = useId();
  return <div className={styles.switchRow}>
    <div className={styles.switchText}>
      <p className={styles.switchLabel} id={`${id}-label`}>{label}</p>
      {description && <p className={styles.hint} id={`${id}-hint`}>{description}</p>}
    </div>
    <button type="button" role="switch" className={styles.switch} aria-checked={checked} aria-labelledby={`${id}-label`}
      aria-describedby={description ? `${id}-hint` : undefined} disabled={disabled} aria-disabled={pending || undefined}
      onClick={() => { if (!pending) onCheckedChange(!checked); }}>
      <span className={styles.track} aria-hidden="true"><span className={styles.thumb} /></span>
    </button>
  </div>;
}
