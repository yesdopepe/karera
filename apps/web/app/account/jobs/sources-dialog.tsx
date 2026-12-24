"use client";

import { useState, type FormEvent } from "react";

import { Button, Dialog, Notice, StatusTag, TextField } from "@/app/ui";
import type { AddedBoard, JobSources } from "@/server/jobs/overview";

import { LocalTime } from "../campaigns/local-time";
import { call, messageOf } from "./call";
import styles from "./jobs.module.css";
import { count } from "./words";

export function SourcesDialog({ open, sources, onClose, onAdded }: { open: boolean; sources: JobSources; onClose: () => void; onAdded: () => Promise<void> }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [added, setAdded] = useState<AddedBoard | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError("");
    setAdded(null);
    if (!link.trim()) { setError("Paste the link of a company job board."); return; }
    setPending(true);
    try {
      const result = await call<AddedBoard>("jobs.addBoard", { link }, true);
      setAdded(result);
      setLink("");
      await onAdded();
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setPending(false);
    }
  }

  return <Dialog open={open} onClose={onClose} busy={pending} title="Job sources"
    description="Karera reads public Greenhouse and Lever boards every six hours. It keeps the full text and closes jobs that leave the board.">
    <form onSubmit={submit} className={styles.addBoard} noValidate>
      <TextField label="Add a company board" type="url" inputMode="url" autoComplete="off" placeholder="https://jobs.lever.co/company" maxLength={500}
        hint="A board you add is shared: its jobs appear for everyone who uses this Karera." error={error || undefined} value={link} onChange={(event) => setLink(event.target.value)} />
      <Button type="submit" variant="primary" pending={pending} pendingLabel="Reading the board…">Add board</Button>
    </form>
    {added && <Notice tone="success" live>
      {added.status === "added" ? `${added.company} was added with ${count(added.openJobs, "open job", "open jobs")}.` : `${added.company} is already here with ${count(added.openJobs, "open job", "open jobs")}.`}
    </Notice>}
    <h3 className={styles.boardsTitle}>{count(sources.boards, "board", "boards")}</h3>
    <ul className={styles.boards}>
      {sources.listed.map((board) => <li key={board.id}>
        <a href={board.url} target="_blank" rel="noreferrer">{board.company}<span className={styles.newTab}> (opens in a new tab)</span></a>
        <span>{board.provider} · {count(board.openJobs, "open job", "open jobs")} · {board.checkedAt ? <>read <LocalTime value={board.checkedAt} /></> : "not read yet"}</span>
        {board.status === "failed" && <StatusTag tone="warning">Last check failed</StatusTag>}
      </li>)}
    </ul>
  </Dialog>;
}
