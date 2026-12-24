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
export function ChatThread({ children, first, last, announcement = "" }: {
  children: ReactNode;
  /** Id of the oldest message shown. When older ones appear above it, the page stays where it is. */
  first?: string;
  /** Id of the newest message. A new one brings the end into view. */
  last?: string;
  /** Read out by screen readers, such as "Karera is writing" and "Reply ready". */
  announcement?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const lastHeight = useRef(0);
  const [away, setAway] = useState(false);

  const toEnd = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    following.current = true;
    element.scrollTop = element.scrollHeight;
    lastTop.current = element.scrollTop;
    lastHeight.current = element.scrollHeight;
    setAway(false);
  }, []);

  const oldest = useRef(first);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || oldest.current === first) return;
    oldest.current = first;
    // Not every browser keeps the place by itself, and none does it at the very top.
    if (!following.current) lastTop.current = element.scrollTop = element.scrollHeight - lastHeight.current + lastTop.current;
    lastHeight.current = element.scrollHeight;
  }, [first]);
  useLayoutEffect(toEnd, [last, toEnd]);

  useEffect(() => {
    const element = scroller.current;
    if (!element || !content.current) return;
    // Also covers a taller message box, a resized window and late fonts.
    const observer = new ResizeObserver(() => {
      if (following.current) toEnd();
      else {
        lastHeight.current = element.scrollHeight;
        setAway(!isAtEnd(position(element)));
      }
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
    lastHeight.current = now.height;
    setAway(!following.current);
  }

  return <div data-slot="thread" className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scroller} data-slot="thread-scroll" role="region" aria-label="Conversation" tabIndex={0} onScroll={scrolled}
      className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-6 focus-visible:-outline-offset-2 md:px-6 md:pt-4 md:pb-7">
      <div ref={content} data-slot="thread-content" className="mx-auto grid max-w-180 gap-6.5 *:min-w-0">{children}</div>
    </div>
    {away && <Button type="button" variant="outline" size="icon" aria-label="Go to the latest message" title="Go to the latest message"
      onClick={() => { toEnd(); scroller.current?.focus({ preventScroll: true }); }}
      className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-float"><ArrowDownIcon aria-hidden="true" /></Button>}
    <p data-slot="thread-announcement" role="status" className="sr-only">{announcement}</p>
  </div>;
}
