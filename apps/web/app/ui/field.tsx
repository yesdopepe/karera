import { CheckIcon, CircleAlertIcon } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";

import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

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

function Hint({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return <p id={id} data-slot="field-hint" className={cn("text-sm text-muted-foreground", className)}>{children}</p>;
}

function FieldError({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return <p id={id} data-slot="field-error" className={cn("flex items-start gap-1.5 text-sm font-medium text-destructive", className)}>
    <CircleAlertIcon data-slot="field-error-icon" aria-hidden="true" className="mt-0.5 size-4" /><span className="min-w-0">{children}</span>
  </p>;
}

function FieldFrame({ controlId, hintId, errorId, text, className, children }: {
  controlId: string; hintId?: string; errorId?: string; text: FieldText; className?: string; children: ReactNode;
}) {
  return <div data-slot="field" className={cn("grid min-w-0 gap-1.5 wrap-anywhere", className)}>
    <label htmlFor={controlId} data-slot="field-label" className="text-[0.9375rem] leading-snug font-medium">
      {text.label}{text.optional && <span className="font-normal text-muted-foreground"> Optional</span>}
    </label>
    {text.hint && <Hint id={hintId}>{text.hint}</Hint>}
    {children}
    {text.error && <FieldError id={errorId}>{text.error}</FieldError>}
  </div>;
}

export function TextField({ label, hint, error, optional, className, id, "aria-describedby": describedBy, ...input }: FieldText & ComponentProps<"input">) {
  const field = useField(id, { hint, error, describedBy });
  return <FieldFrame controlId={field.control.id} hintId={field.hintId} errorId={field.errorId}
    text={{ label, hint, error, optional }} className={className}>
    <Input type="text" {...input} {...field.control} />
  </FieldFrame>;
}

export function TextArea({ label, hint, error, optional, className, id, "aria-describedby": describedBy, rows = 4, ...input }: FieldText & ComponentProps<"textarea">) {
  const field = useField(id, { hint, error, describedBy });
  return <FieldFrame controlId={field.control.id} hintId={field.hintId} errorId={field.errorId}
    text={{ label, hint, error, optional }} className={className}>
    <Textarea rows={rows} {...input} {...field.control} />
  </FieldFrame>;
}

export type SelectOption = { value: string; label: string; disabled?: boolean };

export function Select({ label, hint, error, optional, className, id, options, children, "aria-describedby": describedBy, ...input }: FieldText & ComponentProps<"select"> & { options?: readonly SelectOption[] }) {
  const field = useField(id, { hint, error, describedBy });
  return <FieldFrame controlId={field.control.id} hintId={field.hintId} errorId={field.errorId}
    text={{ label, hint, error, optional }} className={className}>
    <NativeSelect {...input} {...field.control}>
      {options?.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      {children}
    </NativeSelect>
  </FieldFrame>;
}

/** A real checkbox input, so forms, `required` and `onChange` work as in plain HTML. */
export function Checkbox({ label, hint, error, className, id, "aria-describedby": describedBy, ...input }: Omit<FieldText, "optional"> & Omit<ComponentProps<"input">, "type">) {
  const field = useField(id, { hint, error, describedBy });
  return <div data-slot="choice" className={cn("min-w-0 wrap-anywhere", className)}>
    <label data-slot="choice-label" className="flex min-h-11 cursor-pointer items-start gap-2.5 py-2.5 leading-normal has-disabled:cursor-not-allowed has-disabled:opacity-60">
      <span data-slot="checkbox-frame" className="relative mt-0.5 size-5 shrink-0">
        <input {...input} {...field.control} type="checkbox" data-slot="checkbox"
          className="peer absolute inset-0 size-5 cursor-[inherit] appearance-none rounded-[5px] border border-input bg-field checked:border-primary checked:bg-primary aria-invalid:border-destructive aria-invalid:inset-ring aria-invalid:inset-ring-destructive forced-colors:appearance-auto" />
        <CheckIcon data-slot="checkbox-mark" aria-hidden="true" strokeWidth={3} className="pointer-events-none absolute inset-0 m-auto hidden size-3.5 text-primary-foreground peer-checked:block forced-colors:hidden!" />
      </span>
      <span className="min-w-0">{label}</span>
    </label>
    {hint && <Hint id={field.hintId} className="-mt-1 mb-1.5 ml-7.5">{hint}</Hint>}
    {error && <FieldError id={field.errorId} className="-mt-1 mb-1.5 ml-7.5">{error}</FieldError>}
  </div>;
}
