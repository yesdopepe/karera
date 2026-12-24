"use client";

import { Button } from "@/app/ui";
import type { JobMark } from "@/server/jobs/search";

import { useJobMark } from "../job-mark";

export function DetailMarks({ jobId, name, initial }: { jobId: string; name: string; initial: JobMark | null }) {
  const { mark, pending, change } = useJobMark(jobId, initial);
  return <>
    <Button aria-pressed={mark === "saved"} aria-label={`${mark === "saved" ? "Saved" : "Save"}: ${name}`} pending={pending === "saved"} onClick={() => void change(mark === "saved" ? null : "saved")}>{mark === "saved" ? "Saved" : "Save"}</Button>
    <Button variant="quiet" aria-pressed={mark === "hidden"} aria-label={`${mark === "hidden" ? "Hidden" : "Hide"}: ${name}`} pending={pending === "hidden"} onClick={() => void change(mark === "hidden" ? null : "hidden")}>{mark === "hidden" ? "Hidden" : "Hide"}</Button>
  </>;
}
