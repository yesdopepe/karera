"use client";

import { ChevronLeftIcon, XIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { currentFocus, focusIsLost, returnFocus } from "@/lib/focus";

import { InPanel } from "../in-panel";

/** From this width the chat stays visible beside the panel. Matches the lg: classes. */
const besideChat = "(min-width: 64rem)";

/**
 * A record next to the chat, or over it on a small screen. Pass it to
 * ChatLayout as `panel`, with a `key` per record so each opens at the top.
 */
export function SidePanel({ title, onClose, children, footer }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Before the chat behind a full-screen panel is hidden, because hiding it takes its focus away.
  useLayoutEffect(() => {
    const before = currentFocus();
    if (!panel.current?.contains(before)) opener.current = before;
  }, []);
  useEffect(() => {
    const element = panel.current;
    // Where the focus was when this panel came. By now a panel that it replaces has given its focus back, perhaps to the message box.
    const before = opener.current;
    const typing = before instanceof HTMLTextAreaElement || before instanceof HTMLInputElement;
    // A panel that Karera opens must not take the cursor out of a message being typed.
    if (!typing || !window.matchMedia(besideChat).matches) heading.current?.focus({ preventScroll: true });
    return () => {
      // Still on screen means React is only re-running the effect.
      if (element?.getClientRects().length) return;
      if (focusIsLost()) returnFocus(opener.current);
    };
  }, []);

  function closeOnEscape(event: KeyboardEvent) {
    // A dialog or menu inside the panel handles its own Escape first.
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onClose();
  }

  return <section ref={panel} data-slot="side-panel" aria-label={title} onKeyDown={closeOnEscape}
    className="fixed inset-0 z-30 flex animate-in flex-col bg-background duration-200 fade-in-0 slide-in-from-right-4 lg:static lg:z-auto lg:w-[min(46%,calc(100%-42rem))] lg:min-w-100 lg:shrink-0 lg:border-l">
    <header data-slot="panel-header" className="flex h-14 shrink-0 items-center gap-1 px-4 lg:pr-3 lg:pl-6">
      <Button type="button" variant="ghost" size="icon" className="-ml-3 lg:hidden" aria-label="Back to chat" onClick={onClose}><ChevronLeftIcon aria-hidden="true" /></Button>
      <h2 ref={heading} tabIndex={-1} data-slot="panel-title" title={title} className="-mx-1.5 min-w-0 flex-1 truncate rounded-sm px-1.5 text-center text-[0.9375rem] font-medium lg:text-left">{title}</h2>
      <Button type="button" variant="ghost" size="icon" className="-mr-3 lg:mr-0" aria-label="Close panel" onClick={onClose}><XIcon aria-hidden="true" /></Button>
    </header>
    {/* Relative, so the hidden parts of its form fields scroll in here and cannot make the page taller than the window. */}
    <div data-slot="panel-body" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-6 wrap-anywhere lg:px-6"><InPanel value>{children}</InPanel></div>
    {footer && <footer data-slot="panel-footer" className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm text-muted-foreground lg:px-6">{footer}</footer>}
  </section>;
}
