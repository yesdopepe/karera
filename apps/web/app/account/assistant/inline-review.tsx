"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import styles from "./assistant.module.css";

type InlineTarget = { element: HTMLDivElement; reveal: () => void };
const InlineTargetContext = createContext<{
  target: InlineTarget | null;
  setTarget: (target: InlineTarget | null) => void;
} | null>(null);
const closeToConversation = { href: "/account/assistant#career-conversation", label: "Close review" };

export function InlineReviewProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<InlineTarget | null>(null);
  return <InlineTargetContext.Provider value={{ target, setTarget }}>{children}</InlineTargetContext.Provider>;
}

export function InlineReviewSlot({ onReveal }: { onReveal: () => void }) {
  const setTarget = useContext(InlineTargetContext)?.setTarget;
  const register = useCallback((element: HTMLDivElement | null) => {
    setTarget?.(element ? { element, reveal: onReveal } : null);
  }, [onReveal, setTarget]);
  return <div className={styles.inlineReviewSlot} ref={register} />;
}

/** The exact source-backed draft stays in the conversation instead of opening a second pane. */
export function InlineOutreachReview({ children }: { children: ReactNode }) {
  const target = useContext(InlineTargetContext)?.target;
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    if (!target) return;
    target.reveal();
    heading.current?.focus({ preventScroll: true });
  }, [target]);
  if (!target) return null;
  return createPortal(
    <section className={styles.inlineReview} aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>Outreach draft review</h2>
      {children}
      <Link className={styles.inlineClose} href={closeToConversation.href} prefetch={false}>Close outreach review</Link>
    </section>, target.element,
  );
}
