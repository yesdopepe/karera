"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  rankIssue, readRankingApproval, readRankingResult, type RankingChoice, type RankingPreferences, type RankingResult,
} from "./chat-ranking-contract";
import styles from "./assistant.module.css";
import { useRankedApplicationEvidence } from "./ranked-application-evidence";

const api = "/api/assistant/ranked-jobs";
type Pending = "approval" | "ranking";

async function post(body: object, signal: AbortSignal): Promise<{ ok: boolean; signedOut: boolean; data: unknown }> {
  const response = await fetch(api, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return { ok: response.ok, signedOut: response.status === 401, data: await response.json().catch(() => null) };
}

export function ChatJobRanking({ proposalCapability, selected }: {
  proposalCapability: string;
  selected: readonly RankingChoice[];
}) {
  const id = useId();
  const { setApplicationEvidence, clearApplicationEvidence } = useRankedApplicationEvidence();
  const active = useRef<AbortController | null>(null);
  const approvedCapability = useRef<string | null>(null);
  const preferenceControl = useRef<HTMLSelectElement>(null);
  const searchControl = useRef<HTMLInputElement>(null);
  const approvedButton = useRef<HTMLButtonElement>(null);
  const outcome = useRef<HTMLHeadingElement>(null);
  const focusAfter = useRef<HTMLElement | null>(null);
  const focusPreference = useRef<"kind" | "search" | null>(null);
  const [field, setField] = useState<"role" | "location" | "remote">("role");
  const [search, setSearch] = useState("");
  // Only the human-readable confirmed preference is rendered. Capabilities
  // live in a component ref/prop, never in form controls or chat persistence.
  const [confirmed, setConfirmed] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [result, setResult] = useState<RankingResult | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => () => {
    active.current?.abort();
    approvedCapability.current = null;
    clearApplicationEvidence();
  }, [clearApplicationEvidence]);
  useEffect(() => {
    if (focusPreference.current && !confirmed && !result) {
      const target = focusPreference.current === "search" ? searchControl.current : null;
      focusPreference.current = null;
      if (target) {
        target.focus();
        target.select();
      } else preferenceControl.current?.focus();
    }
    const from = focusAfter.current;
    if (!from) return;
    focusAfter.current = null;
    if (document.activeElement !== from && document.activeElement !== document.body) return;
    if (confirmed) approvedButton.current?.focus();
    else if (result && outcome.current) {
      outcome.current.focus({ preventScroll: true });
      outcome.current.scrollIntoView({ block: "start" });
    }
  }, [confirmed, result]);

  function clearApproval(focus: "kind" | "search" = "kind") {
    setNotice(pending === "ranking" ? "Stopped waiting. The request you approved may still finish, but its results won’t be shown here." : "");
    focusPreference.current = focus;
    clearApplicationEvidence();
    active.current?.abort();
    active.current = null;
    approvedCapability.current = null;
    setPending(null);
    setConfirmed("");
    setResult(null);
    setError("");
  }

  async function confirmPreference(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    if (active.current || (!query && field !== "remote")) return;
    const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const controller = new AbortController();
    active.current = controller;
    setPending("approval");
    setError("");
    setNotice("");
    setResult(null);
    const preference = field === "remote" ? "Remote work" : query;
    const preferences: RankingPreferences = {
      role: field === "role" ? query : "",
      location: field === "location" ? query : "",
      workMode: field === "remote" ? "remote" : "any",
    };
    try {
      const reply = await post({ action: "approve", decision: "approve-exact-ranking-context", proposalCapability, selected, preferences },
        controller.signal);
      if (active.current !== controller || controller.signal.aborted) return;
      const capability = reply.ok ? readRankingApproval(reply.data) : null;
      if (!capability) {
        const rejection = readRankingResult(reply.data);
        setError(reply.signedOut ? "Sign in again to rank openings." :
          "message" in rejection ? rejection.message : "These choices couldn’t be verified for ranking. Check the excerpt and try again.");
        return;
      }
      approvedCapability.current = capability;
      focusAfter.current = document.activeElement === from ? from : null;
      setConfirmed(preference);
    } catch {
      if (active.current === controller && !controller.signal.aborted) setError("The preference couldn’t be confirmed. Try again.");
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setPending(null);
      }
    }
  }

  async function rank() {
    const approval = approvedCapability.current;
    if (!approval || active.current) return;
    // Never retry automatically or reuse a possibly spent permission.
    approvedCapability.current = null;
    clearApplicationEvidence();
    const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const controller = new AbortController();
    active.current = controller;
    setPending("ranking");
    setError("");
    setResult(null);
    try {
      const reply = await post({ action: "rank", decision: "rank-with-approved-facts-once", approvalCapability: approval },
        controller.signal);
      if (active.current !== controller || controller.signal.aborted) return;
      const parsed = readRankingResult(reply.data);
      focusAfter.current = document.activeElement === from ? from : null;
      setResult(reply.signedOut ? rankIssue("approval-invalid") :
        !reply.ok && (parsed.status === "ranked" || parsed.status === "abstained") ? rankIssue() : parsed);
      if (reply.signedOut) setError("Sign in again to rank openings.");
    } catch {
      if (active.current === controller && !controller.signal.aborted) {
        focusAfter.current = document.activeElement === from ? from : null;
        setResult(rankIssue());
      }
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setPending(null);
        setConfirmed("");
      }
    }
  }

  return <section className={styles.chatRanking} aria-labelledby={id}>
    <h4 id={id}>Find openings with these facts</h4>
    {!result && (!confirmed ? <form onSubmit={confirmPreference} className={styles.chatRankingForm}>
      <p>What matters most for this search?</p>
      <label>Search preference
        <select ref={preferenceControl} value={field} onChange={event => {
          const choice = event.target.value;
          if (choice === "role" || choice === "location" || choice === "remote") {
            setField(choice);
            setSearch("");
            setError("");
          }
        }} disabled={Boolean(pending)}>
          <option value="role">Job title or field</option>
          <option value="location">City or country</option>
          <option value="remote">Remote work</option>
        </select>
      </label>
      {field !== "remote" && <label>{field === "role" ? "What role should I look for?" : "Where should I look?"}
        <input ref={searchControl} name={field} autoComplete="off" maxLength={80} required disabled={Boolean(pending)}
          value={search} onChange={event => { setSearch(event.target.value); setError(""); }}
          placeholder={field === "role" ? "e.g. Data engineer" : "e.g. Istanbul"} />
      </label>}
      <p className={styles.jobResultsNote}>Use a role or broad location, not personal contact details.</p>
      <button type="submit" className={styles.subtleButton} aria-disabled={Boolean(pending)}>Confirm search preference</button>
    </form> : <div>
      <p><strong>Search preference:</strong> {confirmed}</p>
      <p id={id + "-consent"}>Karera checks supported public job boards. Together AI receives the facts you approved, this preference and relevant excerpts from listings for this run. It does not receive the CV file or the surrounding excerpt. No employer gets your information.</p>
      <div className={styles.inlineReviewActions}>
        <button ref={approvedButton} type="button" className={styles.welcomeFindJobs} aria-disabled={Boolean(pending)}
          aria-describedby={id + "-consent"} onClick={() => void rank()}>Rank openings with Together AI</button>
        <button type="button" className={styles.subtleButton} onClick={() => clearApproval()}>
          {pending === "ranking" ? "Stop waiting" : "Change preference"}
        </button>
      </div>
    </div>)}
    {pending && <p role="status">{pending === "ranking" ? "Checking public postings and ranking supported matches…" : "Checking your selected facts and preference…"}</p>}
    {result && <>
      <div aria-live="polite">
        <h5 tabIndex={-1} ref={outcome}>{result.status === "ranked" ? "Ranked public openings"
          : result.status === "no-matches" ? "No openings matched this search"
            : result.status === "abstained" ? "No recommendations supported by the evidence" : "Couldn’t rank openings"}</h5>
        {"message" in result ? <p>{result.message}</p> : result.status === "abstained"
          ? <p>Karera checked {result.considered} {result.considered === 1 ? "posting" : "postings"} but could not support a recommendation with the available evidence.</p>
          : <p>Ranked {result.jobs.length} of {result.considered} checked {result.considered === 1 ? "opening" : "openings"}.</p>}
        {result.partial && <p className={styles.jobResultsNote}>Partial results: some boards or listings couldn’t be checked.</p>}
      </div>
      {result.status === "ranked" && <ol className={styles.chatRankingJobs}>
        {result.jobs.map(job => <li key={job.key}>
          <article>
            <h6>{job.title}</h6>
            <p>{job.company}{job.location && <> · {job.location}</>} · {job.provider}</p>
            <div className={styles.inlineReviewActions}>
              <Link className={styles.chatRankingReview} href={job.reviewHref} prefetch={false}
                onNavigate={() => {
                  // Transfer only to the matched in-tab workspace. Modified
                  // clicks and new tabs have no capability and fall back safely.
                  if (job.applicationEvidence) setApplicationEvidence(job.applicationEvidence.scope, job.applicationEvidence.capability);
                  else clearApplicationEvidence();
                }} aria-label={"Review application for " + job.title}>Review application</Link>
              <a href={job.sourceUrl} target="_blank" rel="noreferrer" aria-label={"Official posting for " + job.title + " (opens in new tab)"}>Official posting</a>
            </div>
            <p className={styles.jobResultsNote}>{job.unknowns.join(" · ")}</p>
            <details>
              <summary>Why this is shown</summary>
              <ul>{job.reasons.map(({ label, quote }, index) =>
                <li key={index}>{label}: <q>{quote}</q></li>)}</ul>
            </details>
          </article>
        </li>)}
      </ol>}
      {result.status === "no-matches" && <p>Try a broader role, a nearby city, or remote work.</p>}
      <button type="button" className={result.status === "no-matches" ? styles.welcomeFindJobs : styles.subtleButton}
        onClick={() => clearApproval(result.status === "no-matches" ? "search" : "kind")}>
        {result.status === "no-matches" ? "Broaden search" : "Change search preference"}
      </button>
    </>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
