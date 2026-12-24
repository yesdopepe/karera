"use client";

import { useId, type ReactNode } from "react";

import { Switch as BaseSwitch } from "@/components/ui/switch";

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
  return <div data-slot="switch-row" className="flex min-h-11 items-start justify-between gap-4 py-2">
    <div data-slot="switch-text" className="min-w-0 wrap-anywhere">
      <p data-slot="switch-label" id={`${id}-label`} className="font-medium">{label}</p>
      {description && <p data-slot="switch-hint" id={`${id}-hint`} className="text-sm text-muted-foreground">{description}</p>}
    </div>
    <BaseSwitch className="-my-2" checked={checked} disabled={disabled} aria-disabled={pending || undefined} aria-labelledby={`${id}-label`}
      aria-describedby={description ? `${id}-hint` : undefined} onCheckedChange={(next) => { if (!pending) onCheckedChange(next); }} />
  </div>;
}
