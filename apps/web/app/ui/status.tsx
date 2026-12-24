import { CheckIcon, CircleAlertIcon, CircleXIcon, InfoIcon, MinusIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const marks: Record<Tone, LucideIcon> = {
  neutral: MinusIcon,
  info: InfoIcon,
  success: CheckIcon,
  warning: CircleAlertIcon,
  danger: CircleXIcon,
};

const notices: Record<Tone, { frame: string; ink: string }> = {
  neutral: { frame: "bg-muted", ink: "text-muted-foreground" },
  info: { frame: "bg-muted", ink: "text-foreground" },
  success: { frame: "bg-soft", ink: "text-primary" },
  warning: { frame: "bg-warning-soft", ink: "text-warning" },
  danger: { frame: "bg-destructive-soft", ink: "text-destructive" },
};

/** A short state next to a record. The text carries the meaning; the colour and mark only support it. */
export function StatusTag({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  const Mark = marks[tone];
  return <Badge tone={tone}><Mark aria-hidden="true" />{children}</Badge>;
}

/** A message inside the page. Set `live` when it appears after an action, so it is announced. */
export function Notice({ tone = "info", title, children, action, live = false, className }: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  live?: boolean;
  className?: string;
}) {
  const Mark = marks[tone];
  const { frame, ink } = notices[tone];
  return <div data-slot="notice" className={cn("flex items-start gap-3 rounded-xl px-4 py-3 wrap-anywhere", frame, className)}
    role={live ? tone === "danger" ? "alert" : "status" : undefined}>
    <Mark data-slot="notice-icon" aria-hidden="true" className={cn("mt-0.5 size-5", ink)} />
    <div data-slot="notice-body" className="grid min-w-0 gap-1">
      {title && <p data-slot="notice-title" className={cn("font-medium", ink)}>{title}</p>}
      {children && <div data-slot="notice-text" className="text-[0.9375rem] *:my-0 *:[*+*]:mt-1.5">{children}</div>}
      {action && <div data-slot="notice-action" className="mt-1.5 flex flex-wrap gap-2 empty:hidden">{action}</div>}
    </div>
  </div>;
}

/** Nothing to show yet: say why, and offer the one thing that changes it. */
export function EmptyState({ title, children, action, headingLevel = 2 }: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return <div data-slot="empty" className="rounded-xl border px-5 py-6 wrap-anywhere">
    <Heading data-slot="empty-title" className="text-lg leading-snug font-semibold tracking-[-0.01em]">{title}</Heading>
    {children && <div data-slot="empty-text" className="mt-1 max-w-[58ch] text-muted-foreground *:my-0">{children}</div>}
    {action && <div data-slot="empty-action" className="mt-4 flex flex-wrap gap-2">{action}</div>}
  </div>;
}

/** Placeholder lines while content loads. `label` is what a screen reader hears. */
export function Skeleton({ lines = 3, label = "Loading…" }: { lines?: number; label?: string }) {
  return <div data-slot="skeleton" className="grid gap-3 py-2" role="status">
    <span data-slot="skeleton-label" className="text-sm text-muted-foreground">{label}</span>
    {Array.from({ length: lines }, (_, index) => <span key={index} data-slot="skeleton-line" aria-hidden="true"
      className="h-3.5 animate-pulse rounded-md bg-accent motion-reduce:animate-none nth-[3n]:w-4/5 nth-[3n+1]:w-3/5" />)}
  </div>;
}
