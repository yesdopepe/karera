import type { Reason } from "@/server/jobs/reasons";

import styles from "./jobs.module.css";

/** Why a job is where it is. The words say the direction, so the sign is only decoration. */
export function ReasonList({ reasons }: { reasons: Reason[] }) {
  if (!reasons.length) return null;
  return <ul className={styles.reasons} aria-label="Why it is here">
    {reasons.map((reason) => <li key={reason.text} data-tone={reason.tone}>
      <span aria-hidden="true">{reason.tone === "for" ? "+" : "−"}</span>
      <span>{reason.text}</span>
    </li>)}
  </ul>;
}
