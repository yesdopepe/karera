"use client";

import { useState } from "react";

import { useToast } from "@/app/ui";
import type { JobMark } from "@/server/jobs/search";

import { call, messageOf } from "./call";

/** Saves or hides one job, and says so when that fails. */
export function useJobMark(jobId: string, initial: JobMark | null) {
  const [mark, setMark] = useState(initial);
  const [pending, setPending] = useState<JobMark | "clear" | null>(null);
  const toast = useToast();
  async function change(next: JobMark | null) {
    if (pending) return;
    setPending(next ?? "clear");
    try {
      await call("jobs.mark", { jobId, mark: next }, true);
      setMark(next);
    } catch (error) {
      toast({ message: messageOf(error), tone: "danger" });
    } finally {
      setPending(null);
    }
  }
  return { mark, pending, change };
}
