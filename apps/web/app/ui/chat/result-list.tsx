import type { ReactNode } from "react";

/** Records found in a chat, such as jobs or companies. */
export function ResultList({ label, children }: { label: string; children: ReactNode }) {
  return <ul data-slot="results" aria-label={label} className="overflow-hidden rounded-xl border bg-card">{children}</ul>;
}

/** `reason` says why this one is here, from the person's own answers or CV. Leave it out rather than guess. `note` says how it stands, in plain text colour. */
export function ResultItem({ title, meta, reason, note, status, action }: {
  title: ReactNode;
  meta?: ReactNode;
  reason?: ReactNode;
  note?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
}) {
  return <li data-slot="result" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-t px-4 py-3.5 first:border-t-0 md:gap-x-4">
    <div data-slot="result-text" className="min-w-0 wrap-anywhere">
      <h3 data-slot="result-title" className="text-[0.9375rem] leading-normal font-semibold">{title}</h3>
      {meta && <p data-slot="result-meta" className="text-sm text-muted-foreground">{meta}</p>}
      {reason && <p data-slot="result-reason" className="text-sm text-primary">{reason}</p>}
      {note && <p data-slot="result-note" className="text-sm">{note}</p>}
      {status && <div data-slot="result-status" className="mt-1.5">{status}</div>}
    </div>
    {action && <div data-slot="result-action" className="flex max-w-[10rem] flex-wrap justify-end gap-2">{action}</div>}
  </li>;
}

/** Anything else that belongs to the record above it, such as its facts or an email. */
export function ResultBlock({ children }: { children: ReactNode }) {
  return <li data-slot="result-block" className="border-t px-4 py-3.5 first:border-t-0">{children}</li>;
}

/** The last line of a list: a quiet button that shows more. Its text lines up with the rows above. */
export function ResultMore({ children }: { children: ReactNode }) {
  return <li data-slot="result-more" className="flex flex-wrap border-t px-[0.35rem] py-1">{children}</li>;
}
