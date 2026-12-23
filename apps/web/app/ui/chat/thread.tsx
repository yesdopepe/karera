"use client";

import { ArrowDownIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { followAfterScroll, isAtEnd, type ScrollPosition } from "./follow";

const position = (element: HTMLElement): ScrollPosition => ({ top: element.scrollTop, height: element.scrollHeight, view: element.clientHeight });

/**
 * The scrolling conversation. It follows new text only while the person is at
 * the end. Scrolling up stops that until they come back or send a message.
 */
export function ChatThread({ children, sentCount, announcement = "" }: {
  children: ReactNode;
  /** How many messages the person has sent. A new one brings the end into view. */
  sentCount: number;
  /** Read out by screen readers, such as "Karera is writing" and "Reply ready". */
  announcement?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);

  const toEnd = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    following.current = true;
    element.scrollTop = element.scrollHeight;
    lastTop.current = element.scrollTop;
    setAway(false);
  }, []);

  useLayoutEffect(toEnd, [sentCount, toEnd]);

  useEffect(() => {
    const element = scroller.current;
    if (!element || !content.current) return;
    // Also covers a taller message box, a resized window and late fonts.
    const observer = new ResizeObserver(() => {
      if (following.current) toEnd();
      else setAway(!isAtEnd(position(element)));
    });
    observer.observe(element);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [toEnd]);

  function scrolled() {
    const element = scroller.current;
    if (!element) return;
    const now = position(element);
    following.current = followAfterScroll(following.current, lastTop.current, now);
    lastTop.current = now.top;
    setAway(!following.current);
  }

  return <div data-slot="thread" className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scroller} data-slot="thread-scroll" role="region" aria-label="Conversation" tabIndex={0} onScroll={scrolled}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-6 focus-visible:-outline-offset-2 md:px-6 md:pt-4 md:pb-7">
      <div ref={content} data-slot="thread-content" className="mx-auto grid max-w-180 gap-6.5 *:min-w-0">{children}</div>
    </div>
    {away && <Button type="button" variant="outline" size="icon" aria-label="Go to the latest message" title="Go to the latest message"
      onClick={() => { toEnd(); scroller.current?.focus({ preventScroll: true }); }}
      className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-float"><ArrowDownIcon aria-hidden="true" /></Button>}
    <p data-slot="thread-announcement" role="status" className="sr-only">{announcement}</p>
  </div>;
}
