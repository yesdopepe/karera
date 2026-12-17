"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ApplicationRunView } from "@/server/assistant/runs/application-run-service";
import styles from "./application-task.module.css";
import { assistantWorkspaceHref } from "./workspace-href";

const endpoint = "/api/assistant/application-task";
const reasons = {
  sources_unavailable: "The job boards weren’t available when Karera tried.",
  no_supported_match: "Karera didn’t find a listing it can prepare with those filters.",
  posting_unavailable: "The selected listing didn’t provide public application questions.",
} as const;

const traceMessages = {
  match: "Found a supported listing.",
  no_supported_match: "No supported listing matched.",
  sources_unavailable: "The job boards were unavailable.",
  review_ready: "Public questions were read and compared with approved profile facts.",
  posting_unavailable: "Public questions could not be loaded.",
  interrupted: "This read did not finish. You can resume the saved task.",
} as const;

function TaskActivity({ trace }: { trace: ApplicationRunView["trace"] }) {
  if (!trace.length) return null;
  return <details>
    <summary>Tool activity and sources</summary>
    <ol>
      {trace.map((step) => <li key={step.tool}>
        <strong>{step.tool === "job_search" ? "Search public job boards" : "Read application questions"}</strong>
        <p>{traceMessages[step.status]}</p>
        {step.tool === "job_search" && step.sources.length > 0 && <ul>
          {step.sources.map((board) => <li key={board.url}>
            <a href={board.url} target="_blank" rel="noopener noreferrer">{board.company} on {board.provider}</a>
            {" ("}{board.status === "ok" ? "checked" : "unavailable"}{")"}
          </li>)}
        </ul>}
        {step.tool === "application_questions" && <a href={step.source} target="_blank" rel="noopener noreferrer">
          Employer listing (new tab)
        </a>}
      </li>)}
    </ol>
  </details>;
}

async function requestTask(init?: RequestInit): Promise<ApplicationRunView | null> {
  const response = await fetch(endpoint, { cache: "no-store", ...init });
  if (!response.ok) throw new Error("Task request was not confirmed");
  return ((await response.json()) as { task: ApplicationRunView | null }).task;
}

function placeTask(disclosure: HTMLDetailsElement | null) {
  disclosure?.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
}

export function ApplicationTask({ className }: { className?: string }) {
  const [task, setTask] = useState<ApplicationRunView | null>(null);
  const [role, setRole] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(true);
  const [verify, setVerify] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);

  const disclosure = useRef<HTMLDetailsElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const openedWithSummary = useRef(false);
  const placeWhenReady = useRef(false);

  function onToggle() {
    if (!disclosure.current?.open) {
      placeWhenReady.current = false;
      return;
    }
    if (!openedWithSummary.current) return;
    openedWithSummary.current = false;
    placeWhenReady.current = busy;
    heading.current?.focus({ preventScroll: true });
    placeTask(disclosure.current);
  }

  useEffect(() => {
    if (busy || !placeWhenReady.current) return;
    placeWhenReady.current = false;
    // Opening can precede the initial read. Align the recovered content once,
    // without taking focus or moving the view if the person already moved on.
    if (disclosure.current?.open && document.activeElement === heading.current) placeTask(disclosure.current);
  }, [busy]);

  useEffect(() => {
    const controller = new AbortController();
    requestTask({ signal: controller.signal }).then((res) => {
      if (!controller.signal.aborted) setTask(res);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setError("Could not check for a saved task.");
        setVerify(true);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, []);

  async function recover() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      setTask(await requestTask());
      setVerify(false);
    } catch {
      setError("Could not check for a saved task.");
      setVerify(true);
    } finally {
      setBusy(false);
    }
  }

  async function update(data: Record<string, unknown>) {
    if (busy || verify) return;
    setError("");
    setBusy(true);
    try {
      setTask(await requestTask({
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      }));
      setConfirm(false);
    } catch {
      // A request can commit even when its response is lost. The signed-in
      // GET discovers the one task on this account; never blindly start over.
      try {
        const recovered = await requestTask();
        setTask(recovered);
        setConfirm(false);
        if (!recovered && data.action !== "remove") setError("No saved task was found. You can retry.");
        if (recovered?.state === "awaiting_location" && data.action === "advance") {
          setError("Location wasn’t confirmed. You can try again.");
        }
        if (recovered && data.action === "remove") setError("The saved task is still there.");
      } catch {
        setVerify(true);
        setError("That step wasn’t confirmed. Check your saved task before retrying.");
      }
    } finally {
      setBusy(false);
    }
  }

  function submitRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!role.trim() || busy || verify) return;
    void update({ action: "start", runId: crypto.randomUUID(), goal: { role: role.trim(), location: null } });
  }

  function answer(value: string) {
    if (task?.state === "awaiting_location") void update({ action: "advance", runId: task.runId, location: value.trim() });
  }

  return (
    <details ref={disclosure} className={className} onToggle={onToggle}>
      <summary onClick={() => { openedWithSummary.current = disclosure.current?.open === false; }}>Application task</summary>
      <section className={styles.task} aria-labelledby="application-task-heading" aria-busy={busy}>
        <div>
          {!task && <p className={styles.kicker}>Saved application task</p>}
          <h3 id="application-task-heading" ref={heading} tabIndex={-1}>
            {task ? "Continue an application" : "Find and prepare an application"}
          </h3>
          {!task && <p>Karera looks for a supported listing and fills what it can from approved facts. Nothing is submitted.</p>}
        </div>

        {task && !verify && <p>
          <strong>Saved search:</strong> {task.goal.role}
          {" · "}{task.goal.location === null ? "Location not yet chosen" : task.goal.location || "Any location"}
        </p>}
        {busy && <p role="status">Checking your task…</p>}
        {error && <p role="alert">{error}</p>}
        {verify && <button type="button" onClick={() => void recover()} disabled={busy}>Check saved task</button>}

        {!verify && !task && !busy && (
          <form onSubmit={submitRole} className={styles.form}>
            <label htmlFor="application-task-role">What role are you looking for?</label>
            <div className={styles.row}>
              <input id="application-task-role" value={role} onChange={(event) => setRole(event.target.value)}
                maxLength={80} placeholder="For example, data engineer" required />
              <button disabled={!role.trim()}>Start and save task</button>
            </div>
            <p>This task’s search and progress are saved to your account, not the full conversation.</p>
          </form>
        )}

        {!verify && task?.state === "awaiting_location" && (
          <form className={styles.form} onSubmit={(event) => { event.preventDefault(); if (location.trim()) answer(location); }}>
            <label htmlFor="application-task-location">{task.question}</label>
            <div className={styles.row}>
              <input id="application-task-location" value={location} onChange={(event) => setLocation(event.target.value)}
                placeholder="For example, Istanbul or remote" maxLength={80} disabled={busy} required />
              <button disabled={busy || !location.trim()}>Find and prepare</button>
            </div>
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => answer("")}>Any location</button>
          </form>
        )}

        {!verify && task?.state === "review_ready" && (
          <div className={styles.result}>
            <p><strong>{task.review.title}</strong></p>
            <p>{task.review.preparedCount} answer(s) prepared. {task.review.outstandingRequired.length} confirmed required question(s) still need review.</p>
            <Link className={styles.reviewAction} href={assistantWorkspaceHref(`/account/application-preview/greenhouse/${task.review.jobId}`, { inlineApplication: true })}
              prefetch={false}>Review application answers</Link>
            {(task.review.projectDraftCountAtPreparation ?? 0) > 0 && <p>
              At preparation, Karera also found {task.review.projectDraftCountAtPreparation} project {task.review.projectDraftCountAtPreparation === 1 ? "draft" : "drafts"} for review.
              {" "}Open the application review to check your current facts.
            </p>}
            <p>Check the full review and employer form for unverified or conditional requirements.</p>
            {task.review.outstandingRequired.length > 0 && <details>
              <summary>See confirmed required questions</summary>
              <ul>{task.review.outstandingRequired.map((field, i) => <li key={i}>{field}</li>)}</ul>
            </details>}
            <a href={task.review.source} target="_blank" rel="noopener noreferrer">Employer source (new tab)</a>
          </div>
        )}

        {!verify && task?.state === "blocked" && <p>{reasons[task.reason]} You can remove this task and try a different search.</p>}
        {!verify && (task?.state === "not_started" || task?.state === "interrupted") && (
          <button type="button" disabled={busy} onClick={() => void update({ action: "advance", runId: task.runId })}>Resume saved task</button>
        )}
        {task && !verify && <div className={styles.links}>
          {confirm ? <>
            <span>Remove this saved task and its preview?</span>
            <button type="button" disabled={busy} onClick={() => void update({ action: "remove", runId: task.runId })}>Confirm removal</button>
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => setConfirm(false)}>Keep task</button>
          </> : <button type="button" className={styles.secondary} disabled={busy} onClick={() => setConfirm(true)}>Remove saved task</button>}
        </div>}
        {task && !verify && <TaskActivity trace={task.trace} />}
      </section>
    </details>
  );
}
