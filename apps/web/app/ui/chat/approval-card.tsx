import { CheckIcon, CircleXIcon, ClockIcon, LoaderCircleIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** `working` ends within minutes. `running` goes on for days, such as a campaign. */
export type ApprovalState = "needs-you" | "working" | "running" | "done" | "failed";

function StateMark({ state }: { state: ApprovalState }) {
  if (state === "needs-you") return <span data-slot="approval-dot" aria-hidden="true" className="size-2 shrink-0 rounded-full bg-dot" />;
  if (state === "working") return <LoaderCircleIcon data-slot="approval-icon" aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />;
  if (state === "running") return <ClockIcon data-slot="approval-icon" aria-hidden="true" className="size-4" />;
  if (state === "done") return <CheckIcon data-slot="approval-icon" aria-hidden="true" className="size-4" />;
  return <CircleXIcon data-slot="approval-icon" aria-hidden="true" className="size-4" />;
}

const inks: Record<ApprovalState, string> = {
  "needs-you": "text-signal", working: "text-muted-foreground", running: "text-primary", done: "text-primary", failed: "text-destructive",
};

/**
 * Something that waits for the person before it leaves Karera.
 * `status` names the state in words. `children` must say what has and has not been sent.
 */
export function ApprovalCard({ state = "needs-you", status, title, children, actions }: {
  state?: ApprovalState;
  status: ReactNode;
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const id = useId();
  return <div data-slot="approval" role="group" data-state={state} aria-labelledby={id} className="grid gap-3 rounded-xl border bg-card p-4 shadow-float wrap-anywhere">
    <p data-slot="approval-status" role="status" className={cn("flex items-center gap-2 text-sm font-medium", inks[state])}><StateMark state={state} />{status}</p>
    <div data-slot="approval-text">
      <h3 id={id} data-slot="approval-title" className="text-[1.0625rem] leading-snug font-semibold tracking-[-0.01em]">{title}</h3>
      <div data-slot="approval-detail" className="mt-0.5 text-sm text-muted-foreground *:my-0">{children}</div>
    </div>
    {actions && <div data-slot="approval-actions" className="flex flex-wrap gap-2">{actions}</div>}
  </div>;
}
