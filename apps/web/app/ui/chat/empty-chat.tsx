"use client";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type Suggestion = { text: string; icon: LucideIcon };

/** The start of a chat: one question, the message box and a few real things to ask for. */
export function EmptyChat({ heading, composer, suggestions = [], onSuggest, children }: {
  heading: ReactNode;
  composer: ReactNode;
  suggestions?: readonly Suggestion[];
  onSuggest?: (text: string) => void;
  /** Anything that needs the person before they start, such as a pending approval. */
  children?: ReactNode;
}) {
  return <div data-slot="empty-chat" className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[4vh] md:pb-[9vh]">
    <div data-slot="empty-chat-body" className="mt-auto grid gap-6.5 md:my-auto">
      <h1 data-slot="empty-chat-title" className="px-4 pb-[7vh] text-center text-[1.625rem] leading-tight font-medium tracking-[-0.025em] wrap-anywhere md:pb-0 md:text-[1.875rem]">{heading}</h1>
      {children && <div data-slot="empty-chat-extra" className="mx-auto grid w-full max-w-186 gap-3 px-3">{children}</div>}
      {composer}
      {suggestions.length > 0 && <ul data-slot="suggestions" aria-label="Suggestions" className="mx-auto flex w-full max-w-186 flex-wrap gap-2 px-3 md:justify-center">
        {suggestions.map(({ text, icon: Icon }) => <li key={text} data-slot="suggestion-item" className="max-w-full">
          <button type="button" data-slot="suggestion" onClick={() => onSuggest?.(text)}
            className="inline-flex min-h-11 max-w-full items-center gap-2.5 rounded-[1.375rem] border bg-background px-4 py-1.5 text-left text-[0.9375rem] leading-snug font-medium wrap-anywhere transition-colors hover:bg-accent"><Icon data-slot="suggestion-icon" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />{text}</button>
        </li>)}
      </ul>}
    </div>
  </div>;
}
