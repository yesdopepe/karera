"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { useApplicantReview } from "./applicant-guidance";
import styles from "./greenhouse.module.css";

export function RecheckQuestions({ workspace = false }: { workspace?: boolean }) {
  const router = useRouter();
  const { resetReview } = useApplicantReview();
  const [pending, startTransition] = useTransition();

  function recheck() {
    if (!workspace) {
      window.location.reload();
      return;
    }

    // Refresh only the review route data. Preserve the Assistant layout and its
    // unsaved chat, but discard pending and confirmed answers in this pane.
    resetReview();
    startTransition(() => router.refresh());
  }

  return (
    <button className={styles.clear} type="button" disabled={pending} onClick={recheck}>
      {pending ? "Rechecking published questions…" : "Recheck published questions"}
    </button>
  );
}
