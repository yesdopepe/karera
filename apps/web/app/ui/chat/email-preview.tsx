import type { ReactNode } from "react";

/** A written email inside a chat card, whole, so that nobody has to open something else to read it. */
export function EmailPreview({ to, subject, body, added, note, actions }: { to: ReactNode; subject: string; body: string; /** A line that is added when the email is sent. */ added?: string; /** What still has to happen, or what already did. */ note?: ReactNode; actions?: ReactNode }) {
  return <div data-slot="email" className="grid gap-3 wrap-anywhere">
    <div data-slot="email-head" className="grid gap-0.5 text-[0.9375rem]">
      <p data-slot="email-to"><span data-slot="email-label" className="text-muted-foreground">To</span> {to}</p>
      <p data-slot="email-subject"><span data-slot="email-label" className="text-muted-foreground">Subject</span> <strong className="font-semibold" data-slot="email-title">{subject}</strong></p>
    </div>
    <p data-slot="email-body" className="border-t pt-3 text-[0.9375rem] leading-relaxed whitespace-pre-wrap">{body}</p>
    {added && <p data-slot="email-added" className="text-[0.9375rem] leading-relaxed text-muted-foreground">{added}</p>}
    {note && <div data-slot="email-note" className="grid gap-1 text-sm text-muted-foreground">{note}</div>}
    {actions && <div data-slot="email-actions" className="flex flex-wrap gap-2">{actions}</div>}
  </div>;
}
