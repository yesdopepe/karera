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
const InlineReviewContext = createContext<{
  inline: boolean;
  provider: "Greenhouse" | "Lever";
  openFull: () => void;
  exit: { href: string; label: string };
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

export function useInlineReview() {
  return useContext(InlineReviewContext);
}

// Both modes share the same mounted server review and job-scoped session.
// Toggling modes is a client-only presentation change, not a second load.
export function InlineReviewPane({ children, provider, resultsHref }: {
  children: ReactNode;
  provider: "Greenhouse" | "Lever";
  resultsHref?: string;
}) {
  const [inline, setInline] = useState(true);
  const pane = useRef<HTMLElement>(null);
  const openFull = useCallback(() => setInline(false), []);
  useEffect(() => {
    if (!inline) pane.current?.focus();
  }, [inline]);

  const exit = resultsHref ? { href: resultsHref, label: "Back to job results" } : closeToConversation;
  return <InlineReviewContext.Provider value={{ inline, provider, openFull, exit }}>
    <section id="career-review" className={styles.reviewPane} ref={pane} tabIndex={-1} aria-label="Career review" hidden={inline}>
      <nav className={styles.reviewControls} aria-label="Review navigation">
        <button className={styles.reviewBack} type="button" onClick={() => setInline(true)}>{provider === "Lever" ? "Back to summary" : "Back to question"}</button>
        <Link className={styles.reviewBack} href={exit.href} prefetch={false}>{exit.label}</Link>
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
      <p className={styles.cardKicker}>{review.provider} · Application review</p>
      <h2 id={id} ref={heading} tabIndex={-1}>{title ?? "Application review unavailable"}</h2>
      {children}
      <nav className={styles.inlineReviewActions} aria-label="Application review options">
        <button className={styles.subtleButton} type="button" onClick={review.openFull}>Full review</button>
        <Link className={styles.inlineClose} href={review.exit.href} prefetch={false}>{review.exit.label}</Link>
      </nav>
    </section>, target.element,
  );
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
