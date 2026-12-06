import Link from "next/link";

import { CopyAnswer } from "../copy-answer";
import type { ExperienceDryRun } from "../profile/cv/facts";
import styles from "./greenhouse.module.css";

export function ExperienceReview({ draft }: { draft: ExperienceDryRun | null }) {
  return (
    <section className={styles.details} aria-labelledby="experience-preview-heading">
      <h2 id="experience-preview-heading">Optional experience answer</h2>
      {draft ? (
        <>
          <p>Practice question: <strong>What experience would you bring?</strong></p>
          <p>This is a dry run from your approved work facts, not an answer pasted into an employer’s form.</p>
          <div className={styles.answer}>
            <p>{draft.answer}</p>
            <CopyAnswer label="experience draft" value={draft.answer} />
          </div>
          <details>
            <summary>Show the approved facts used</summary>
            <ul>{draft.sources.map(({ label, value }) => <li key={label}><strong>{label}:</strong> {value}</li>)}</ul>
          </details>
        </>
      ) : <p>No approved work facts yet. Karera does not guess experience from your account or job description.</p>}
      <Link href="/account/application-preview/profile/cv" prefetch={false}>
        {draft ? "Review approved work facts" : "Review work facts from a CV"}
      </Link>
    </section>
  );
}
