"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { requestHunterContacts, reviewedHunterDomain, type HunterLookupResult } from "./hunter-contact-lookup";
import styles from "./pilot.module.css";

const outcomes = {
  disabled: "Hunter isn’t configured for this environment. No lookup was sent.",
  unavailable: "The lookup couldn’t finish. Try again when ready; an earlier attempt may count toward the daily limit.",
  "daily-limit": "The daily lookup limit has been reached. Try after midnight UTC.",
  "provider-limited": "Hunter is limiting requests right now. Try again later.",
  recheck: "This lookup could not be authorized. Check the official company source again.",
  "sign-in-required": "Your session expired. Sign in again before looking up contacts.",
};

export function HunterContactLookup() {
  const description = useId();
  const operation = useRef<AbortController | null>(null);
  const lastTrigger = useRef<HTMLElement | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<HunterLookupResult | { state: "idle" | "pending" }>({ state: "idle" });

  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (state.state === "idle" || state.state === "pending" || !lastTrigger.current) return;
    const prior = lastTrigger.current;
    lastTrigger.current = null;
    if (document.activeElement === document.body || document.activeElement === prior) {
      status.current?.focus({ preventScroll: true });
    }
  }, [state.state]);

  async function lookup() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    lastTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setState({ state: "pending" });
    try {
      const result = await requestHunterContacts(controller.signal);
      if (!controller.signal.aborted) setState(result);
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }

  const retryable = state.state === "unavailable";
  const issue = state.state in outcomes ? outcomes[state.state as keyof typeof outcomes] : null;

  return <details className={`${styles.maintenance} ${styles.contactLookup}`}>
    <summary>Find public work contacts</summary>
    {state.state !== "available" && <p id={description}>Send <strong>{reviewedHunterDomain}</strong> to Hunter to look up work contacts. This can use one lookup credit. Karera won’t save contacts or send email.</p>}
    {(state.state === "idle" || retryable || state.state === "pending") &&
      <button type="button" aria-describedby={description} disabled={state.state === "pending"} onClick={() => void lookup()}>
        {state.state === "pending" ? "Checking Hunter…" : retryable ? "Try Hunter again" : "Find contacts with Hunter"}
      </button>}
    {state.state === "pending" && <p role="status">Looking up {reviewedHunterDomain} on Hunter…</p>}
    {issue && <p ref={status} tabIndex={-1} role={retryable ? "alert" : "status"} className={styles.notice}>
      {issue}{state.state === "sign-in-required" && <> <Link href="/sign-in">Sign in</Link></>}
    </p>}
    {state.state === "available" && <>
      <p role="status" tabIndex={-1} ref={status}>{state.candidates.length
        ? `${state.candidates.length} Hunter-reported ${state.candidates.length === 1 ? "contact" : "contacts"} for ${reviewedHunterDomain}. Not verified.`
        : `Hunter found no qualifying public work contacts for ${reviewedHunterDomain}.`}</p>
      {state.candidates.length > 0 && <ul className={styles.contactCandidates} aria-label="Unverified work contacts">
        {state.candidates.map(({ email, name, position, sourceUrl }) => <li key={email}>
          <strong>{name}</strong> · {position}
          <div>{email}</div>
          <a href={sourceUrl} target="_blank" rel="noopener noreferrer">Public source reported by Hunter (new tab)</a>
        </li>)}
      </ul>}
      <p className={styles.boundary}>Nothing saved or sent.</p>
    </>}
  </details>;
}
