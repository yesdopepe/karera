import { memo, type ReactNode } from "react";

import { VisuallyHidden } from "../visually-hidden";
import { Markdown } from "./markdown";

/** What the person wrote, exactly as typed. `children` holds attachments. */
export function UserMessage({ text, children }: { text: string; children?: ReactNode }) {
  return <article data-slot="user-message" className="grid justify-items-end gap-2">
    <VisuallyHidden as="h2">You</VisuallyHidden>
    {children}
    <p data-slot="user-text" className="max-w-[88%] rounded-2xl bg-muted px-4.5 py-2.5 whitespace-pre-wrap wrap-anywhere md:max-w-[82%]">{text}</p>
  </article>;
}

const Text = memo(Markdown);

/**
 * One reply. `steps` shows what was done, `text` is Markdown without
 * clickable links, and `children`
 * holds results, questions and approval cards.
 */
export function AssistantMessage({ text, steps, streaming = false, children }: {
  text?: string;
  steps?: ReactNode;
  streaming?: boolean;
  children?: ReactNode;
}) {
  return <article data-slot="assistant-message" aria-busy={streaming || undefined} className="grid min-w-0 gap-3.5 *:min-w-0">
    <VisuallyHidden as="h2">Karera</VisuallyHidden>
    {steps && <div data-slot="steps" className="grid gap-1.5">{steps}</div>}
    {text && <Text text={text} links={false} />}
    {streaming && !text && !steps && <p data-slot="thinking" className="animate-pulse text-muted-foreground motion-reduce:animate-none">Thinking…</p>}
    {children}
  </article>;
}
