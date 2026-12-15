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
const InlineReviewContext = createContext<{ inline: boolean; openFull: () => void } | null>(null);
const closeHref = "/account/assistant#career-conversation";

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

export function useInlineReview() {
  return useContext(InlineReviewContext);
}

// Both modes share the same mounted server review and job-scoped session.
// Toggling modes is a client-only presentation change, not a second load.
export function InlineReviewPane({ children }: { children: ReactNode }) {
  const [inline, setInline] = useState(true);
  const pane = useRef<HTMLElement>(null);
  const openFull = useCallback(() => setInline(false), []);
  useEffect(() => {
    if (!inline) pane.current?.focus();
  }, [inline]);

  return <InlineReviewContext.Provider value={{ inline, openFull }}>
    <section id="career-review" className={styles.reviewPane} ref={pane} tabIndex={-1} aria-label="Career review" hidden={inline}>
      <nav className={styles.reviewControls} aria-label="Review navigation">
        <button className={styles.reviewBack} type="button" onClick={() => setInline(true)}>Back to question</button>
        <Link className={styles.reviewBack} href={closeHref} prefetch={false}>Close review</Link>
      </nav>
      {children}
    </section>
  </InlineReviewContext.Provider>;
}

export function InlineReviewCard({ title, children }: { title?: string; children: ReactNode }) {
  const review = useInlineReview();
  const target = useContext(InlineTargetContext)?.target;
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    if (review?.inline && target) {
      target.reveal();
      heading.current?.focus({ preventScroll: true });
    }
  }, [review?.inline, target, title]);
  if (!review?.inline || !target) return null;

  return createPortal(
    <section className={styles.inlineReview} aria-labelledby={id}>
      <p className={styles.cardKicker}>Greenhouse · Application review</p>
      <h2 id={id} ref={heading} tabIndex={-1}>{title ?? "Application review unavailable"}</h2>
      {children}
      <nav className={styles.inlineReviewActions} aria-label="Application review options">
        <button className={styles.subtleButton} type="button" onClick={review.openFull}>Full review</button>
        <Link className={styles.inlineClose} href={closeHref} prefetch={false}>Close review</Link>
      </nav>
    </section>, target.element,
  );
}
