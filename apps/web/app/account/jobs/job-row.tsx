"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { Button, StatusTag } from "@/app/ui";
import type { JobCard } from "@/server/jobs/search";

import { useJobMark } from "./job-mark";
import styles from "./jobs.module.css";
import { ReasonList } from "./reason-list";
import { dayLabel, factsLine } from "./words";

export function JobRow({ job }: { job: JobCard }) {
  const { mark, pending, change } = useJobMark(job.id, job.mark);
  const undo = useRef<HTMLDivElement>(null);
  // Hiding removes the button that was pressed, so move focus to the way back.
  const justHidden = mark === "hidden" && job.mark !== "hidden";
  useEffect(() => { if (justHidden) undo.current?.querySelector("button")?.focus(); }, [justHidden]);
  if (justHidden) return <li className={styles.hiddenJob}>
    <span>{job.title} at {job.company} is hidden.</span>
    <div ref={undo}><Button variant="quiet" pending={pending !== null} onClick={() => void change(job.mark)}>Undo</Button></div>
  </li>;

  const facts = factsLine(job);
  const name = `${job.title} at ${job.company}`;
  return <li className={styles.job}>
    <div className={styles.jobText}>
      <h3><Link href={`/account/jobs/${job.id}`} prefetch={false}>{job.title}</Link></h3>
      {(mark === "saved" || !job.active) && <div className={styles.tags}>
        {mark === "saved" && <StatusTag tone="success">Saved</StatusTag>}
        {!job.active && <StatusTag tone="warning">Closed</StatusTag>}
      </div>}
      <p className={styles.jobMeta}>{[job.company, job.location, job.postedAt && `Posted ${dayLabel(job.postedAt)}`].filter(Boolean).join(" · ")}</p>
      {facts && <p className={styles.jobFacts}>{facts}</p>}
      <ReasonList reasons={job.reasons} />
    </div>
    <div className={styles.jobActions}>
      {mark === "hidden"
        ? <Button variant="quiet" aria-label={`Show ${name} again`} pending={pending !== null} onClick={() => void change(null)}>Show again</Button>
        : <>
          <Button variant="quiet" aria-label={`${mark === "saved" ? "Remove from saved" : "Save"}: ${name}`} pending={pending === "saved" || pending === "clear"}
            onClick={() => void change(mark === "saved" ? null : "saved")}>{mark === "saved" ? "Unsave" : "Save"}</Button>
          <Button variant="quiet" aria-label={`Hide: ${name}`} pending={pending === "hidden"} onClick={() => void change("hidden")}>Hide</Button>
        </>}
    </div>
  </li>;
}
