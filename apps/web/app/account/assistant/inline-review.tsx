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
type ReviewPresentation = "inline" | "full" | "paused";
const InlineReviewContext = createContext<{
  presentation: ReviewPresentation;
  draftTarget: HTMLDivElement | null;
  setDraftTarget: (target: HTMLDivElement | null) => void;
  inline: boolean;
  provider: "Greenhouse" | "Lever";
  openFull: () => void;
  pause: () => void;
  resume: () => void;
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

export function useInlineApplicationDraftTarget(): HTMLDivElement | null {
  const review = useInlineReview();
  return review?.presentation === "inline" ? review.draftTarget : null;
}

// All presentations share the same mounted server review and job-scoped
// session. Pausing hides form controls, not the ApplicantReviewSession.
// A different selected posting still remounts the pane via the page’s key.
export function InlineReviewPane({ children, provider, resultsHref }: {
  children: ReactNode;
  provider: "Greenhouse" | "Lever";
  resultsHref?: string;
}) {
  const [presentation, setPresentation] = useState<ReviewPresentation>("inline");
  const [draftTarget, setDraftTarget] = useState<HTMLDivElement | null>(null);
  const inline = presentation !== "full";
  const pane = useRef<HTMLElement>(null);
  const openFull = useCallback(() => setPresentation("full"), []);
  const pause = useCallback(() => setPresentation("paused"), []);
  const resume = useCallback(() => setPresentation("inline"), []);
  useEffect(() => {
    if (!inline) pane.current?.focus();
  }, [inline]);

  const exit = resultsHref ? { href: resultsHref, label: "Back to job results" } : closeToConversation;
  return <InlineReviewContext.Provider value={{ presentation, draftTarget, setDraftTarget, inline, provider, openFull, exit, pause, resume }}>
    <section id="career-review" className={styles.reviewPane} ref={pane} tabIndex={-1} aria-label="Career review" hidden={inline}>
      <nav className={styles.reviewControls} aria-label="Review navigation">
        <button className={styles.reviewBack} type="button" onClick={resume}>{provider === "Lever" ? "Back to summary" : "Back to question"}</button>
        <button className={styles.reviewBack} type="button" onClick={pause}>Pause review</button>
        <Link className={styles.reviewBack} href={exit.href} prefetch={false}>{exit.label}</Link>
      </nav>
      {children}
    </section>
  </InlineReviewContext.Provider>;
}

function DraftSlot({ onMount }: { onMount: (element: HTMLDivElement | null) => void }) {
  return <div ref={onMount} data-application-draft-slot />;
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
  }, [review?.inline, review?.presentation, target, title]);
  if (!review?.inline || !target) return null;

  const paused = review.presentation === "paused";
  return createPortal(
    <section className={styles.inlineReview} aria-labelledby={id}>
      <p className={styles.cardKicker}>{review.provider} · Application review</p>
      <h2 id={id} ref={heading} tabIndex={-1}>{title ?? "Application review unavailable"}</h2>
      {paused ? <p role="status">Review paused in this tab. Closing or reloading it clears unsaved answers.</p> : children}
      <nav className={styles.inlineReviewActions} aria-label="Application review options">
        {paused ? <button className={styles.subtleButton} type="button" onClick={review.resume}>Continue application</button> : <>
          <button className={styles.subtleButton} type="button" onClick={review.openFull}>Full review</button>
          <button className={styles.subtleButton} type="button" onClick={review.pause}>Pause review</button>
        </>}
        <Link className={styles.inlineClose} href={review.exit.href} prefetch={false}>{review.exit.label}</Link>
      </nav>
      {!paused && <DraftSlot onMount={review.setDraftTarget} />}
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
