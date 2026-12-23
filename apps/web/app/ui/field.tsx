import { useId, type ComponentProps, type ReactNode } from "react";

import { cx } from "./cx";
import styles from "./field.module.css";

type FieldText = {
  label: ReactNode;
  /** Shown under the label and read out with the control. */
  hint?: ReactNode;
  /** Marks the control invalid. Say what is wrong and how to fix it. */
  error?: ReactNode;
  /** Adds "Optional" after the label. */
  optional?: boolean;
};

function useField(id: string | undefined, { hint, error, describedBy }: { hint: ReactNode; error: ReactNode; describedBy?: string }) {
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  return {
    hintId, errorId,
    control: {
      id: controlId,
      "aria-describedby": [describedBy, hintId, errorId].filter(Boolean).join(" ") || undefined,
      "aria-invalid": error ? true as const : undefined,
    },
  };
}

function FieldFrame({ controlId, hintId, errorId, text, className, children }: {
  controlId: string; hintId?: string; errorId?: string; text: FieldText; className?: string; children: ReactNode;
}) {
  return <div className={cx(styles.field, className)}>
    <label htmlFor={controlId} className={styles.label}>
      {text.label}{text.optional && <span className={styles.optional}> Optional</span>}
    </label>
    {text.hint && <p id={hintId} className={styles.hint}>{text.hint}</p>}
    {children}
    {text.error && <p id={errorId} className={styles.error}><ErrorMark />{text.error}</p>}
  </div>;
}

function ErrorMark() {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <circle cx="8" cy="8" r="6.5" /><path d="M8 4.8v3.8M8 11.2v.1" />
  </svg>;
}

export function TextField({ label, hint, error, optional, className, id, "aria-describedby": describedBy, ...input }: FieldText & ComponentProps<"input">) {
  const field = useField(id, { hint, error, describedBy });
  return <FieldFrame controlId={field.control.id} hintId={field.hintId} errorId={field.errorId}
    text={{ label, hint, error, optional }} className={className}>
    <input type="text" {...input} {...field.control} className={styles.control} />
  </FieldFrame>;
}

export function TextArea({ label, hint, error, optional, className, id, "aria-describedby": describedBy, rows = 4, ...input }: FieldText & ComponentProps<"textarea">) {
  const field = useField(id, { hint, error, describedBy });
  return <FieldFrame controlId={field.control.id} hintId={field.hintId} errorId={field.errorId}
    text={{ label, hint, error, optional }} className={className}>
    <textarea rows={rows} {...input} {...field.control} className={cx(styles.control, styles.area)} />
  </FieldFrame>;
}

export type SelectOption = { value: string; label: string; disabled?: boolean };

export function Select({ label, hint, error, optional, className, id, options, children, "aria-describedby": describedBy, ...input }: FieldText & ComponentProps<"select"> & { options?: readonly SelectOption[] }) {
  const field = useField(id, { hint, error, describedBy });
  return <FieldFrame controlId={field.control.id} hintId={field.hintId} errorId={field.errorId}
    text={{ label, hint, error, optional }} className={className}>
    <select {...input} {...field.control} className={cx(styles.control, styles.select)}>
      {options?.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      {children}
    </select>
  </FieldFrame>;
}

export function Checkbox({ label, hint, error, className, id, "aria-describedby": describedBy, ...input }: Omit<FieldText, "optional"> & Omit<ComponentProps<"input">, "type">) {
  const field = useField(id, { hint, error, describedBy });
  return <div className={cx(styles.choice, className)}>
    <label className={styles.choiceLabel}>
      <input {...input} {...field.control} type="checkbox" className={styles.checkbox} />
      <span>{label}</span>
    </label>
    {hint && <p id={field.hintId} className={cx(styles.hint, styles.choiceNote)}>{hint}</p>}
    {error && <p id={field.errorId} className={cx(styles.error, styles.choiceNote)}><ErrorMark />{error}</p>}
  </div>;
}
