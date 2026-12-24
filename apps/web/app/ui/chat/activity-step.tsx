import { CheckIcon, ChevronRightIcon, CircleXIcon, LoaderCircleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { VisuallyHidden } from "../visually-hidden";

export type StepState = "running" | "done" | "failed";

const marks = {
  running: { icon: LoaderCircleIcon, className: "animate-spin text-primary motion-reduce:animate-none", spoken: "In progress: " },
  done: { icon: CheckIcon, className: "text-primary", spoken: "Done: " },
  failed: { icon: CircleXIcon, className: "text-destructive", spoken: "Failed: " },
} as const;

/** One thing Karera did, in plain words with real numbers. `children` opens under it for detail. */
export function ActivityStep({ state, label, children }: { state: StepState; label: ReactNode; children?: ReactNode }) {
  const mark = marks[state];
  const line = <>
    <mark.icon data-slot="step-icon" aria-hidden="true" className={cn("mt-0.75 size-4", mark.className)} />
    <span className="min-w-0 wrap-anywhere"><VisuallyHidden>{mark.spoken}</VisuallyHidden>{label}</span>
  </>;
  const row = "flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground";
  if (!children) return <p data-slot="step" data-state={state} className={row}>{line}</p>;
  return <details data-slot="step" data-state={state} className="group/step">
    <summary data-slot="step-summary" className={cn(row, "min-h-11 w-fit list-none items-center rounded-md hover:text-foreground [&_[data-slot=step-icon]]:mt-0 [&::-webkit-details-marker]:hidden")}>
      {line}<ChevronRightIcon data-slot="step-toggle" aria-hidden="true" className="size-4 transition-transform group-open/step:rotate-90" />
    </summary>
    <div data-slot="step-detail" className="ml-6.5 pb-1 text-sm text-muted-foreground wrap-anywhere *:my-0">{children}</div>
  </details>;
}

/** The steps of a finished answer, folded into one line. The answer leads, and every step is one click away. */
export function StepGroup({ count, children }: { count: number; children: ReactNode }) {
  return <details data-slot="step-group" className="group/steps">
    <summary data-slot="step-group-summary" className="flex min-h-11 w-fit list-none items-center gap-2.5 rounded-md text-sm leading-relaxed text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
      <CheckIcon data-slot="step-icon" aria-hidden="true" className="size-4 text-primary" />Done in {count} steps
      <ChevronRightIcon data-slot="step-toggle" aria-hidden="true" className="size-4 transition-transform group-open/steps:rotate-90" />
    </summary>
    <div data-slot="step-group-list" className="grid gap-1.5 pt-1">{children}</div>
  </details>;
}
