import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const heading = "leading-snug font-semibold tracking-[-0.01em]";

export function HeaderRow({ children, actions, className }: { children: ReactNode; actions?: ReactNode; className?: string }) {
  return <div data-slot="header-row" className={cn("flex flex-wrap items-start justify-between gap-x-6 gap-y-3", className)}>
    <div data-slot="header-text" className="min-w-0 flex-[1_1_22rem] wrap-anywhere">{children}</div>
    {actions && <Actions>{actions}</Actions>}
  </div>;
}

export function Description({ children }: { children: ReactNode }) {
  return <div data-slot="description" className="mt-1 max-w-[64ch] text-muted-foreground *:my-0">{children}</div>;
}

/** A titled part of a page. */
export function Section({ title, description, actions, id, headingLevel = 2, children }: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Used for the heading, so in-page links can point at it. */
  id: string;
  headingLevel?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return <section data-slot="section" className="mt-8" aria-labelledby={id}>
    <HeaderRow actions={actions} className="mb-3">
      <Heading id={id} data-slot="section-title" className={cn("scroll-mt-4 text-lg", heading)}>{title}</Heading>
      {description && <Description>{description}</Description>}
    </HeaderRow>
    {children}
  </section>;
}

/** A row of buttons that wraps on small screens. Put the main action first. */
export function Actions({ children, className }: { children: ReactNode; className?: string }) {
  return <div data-slot="actions" className={cn("flex max-w-full flex-wrap items-center gap-2", className)}>{children}</div>;
}

export function RecordList({ label, children }: { label: string; children: ReactNode }) {
  return <ul data-slot="records" className="overflow-hidden rounded-xl border bg-card" aria-label={label}>{children}</ul>;
}

/** One saved thing: what it is, where it stands, and what can be done with it. */
export function RecordItem({ title, href, meta, status, actions, headingLevel = 3, current = false, children }: {
  title: ReactNode;
  href?: string;
  meta?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  current?: boolean;
  children?: ReactNode;
}) {
  const Heading = `h${headingLevel}` as const;
  return <li data-slot="record" aria-current={current || undefined}
    className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t px-4 py-3.5 first:border-t-0 aria-[current=true]:bg-soft">
    <div data-slot="record-text" className="min-w-0 flex-[1_1_16rem] wrap-anywhere">
      <div data-slot="record-top" className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <Heading data-slot="record-title" className="text-[0.9375rem] leading-normal font-semibold">
          {href ? <Link data-slot="record-link" href={href} prefetch={false} className="relative inline-block max-w-full underline-offset-4 after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:min-h-full after:-translate-y-1/2 hover:underline">{title}</Link> : title}
        </Heading>
        {status}
      </div>
      {meta && <p data-slot="record-meta" className="text-sm text-muted-foreground">{meta}</p>}
      {children && <div data-slot="record-body" className="mt-1.5 text-[0.9375rem] *:my-0 *:[*+*]:mt-1.5">{children}</div>}
    </div>
    {actions && <Actions className="max-sm:w-full">{actions}</Actions>}
  </li>;
}

export type DescriptionItem = {
  term: ReactNode;
  detail: ReactNode;
  /** Where the value came from. */
  note?: ReactNode;
  /** One quiet button, such as Edit. Name the fact in its aria-label. */
  action?: ReactNode;
  key?: string;
};

export function DescriptionList({ items }: { items: readonly DescriptionItem[] }) {
  // A container query, so it also stacks in the narrow chat panel on a wide screen.
  return <div data-slot="facts-frame" className="@container">
    <dl data-slot="facts">
      {items.map((item, index) => <div key={item.key ?? (typeof item.term === "string" ? item.term : index)} data-slot="fact"
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-t py-3 first:border-t-0 @2xl:grid-cols-[13rem_minmax(0,1fr)_auto] @2xl:items-baseline">
        <dt data-slot="fact-term" className="text-sm text-muted-foreground wrap-anywhere">{item.term}</dt>
        <dd data-slot="fact-detail" className="col-start-1 min-w-0 wrap-anywhere @2xl:col-start-2">
          {item.detail}{item.note && <p data-slot="fact-note" className="text-sm text-primary">{item.note}</p>}
        </dd>
        {item.action && <dd data-slot="fact-action" className="col-start-2 row-span-2 row-start-1 @2xl:col-start-3 @2xl:row-span-1">{item.action}</dd>}
      </div>)}
    </dl>
  </div>;
}
