import { ReviewProfileLink } from "../review-frame";

import { CopyAnswer } from "../copy-answer";
import type { ExperienceDryRun } from "../profile/cv/facts";
import styles from "./greenhouse.module.css";

export function ExperienceReview({ draft, workspace = false }: { draft: ExperienceDryRun | null; workspace?: boolean }) {
  if (workspace && !draft) return <p className={styles.optionalWork}>
    No approved work facts. <ReviewProfileLink href="/account/application-preview/profile/cv" workspace={workspace}>
      Review work facts from a CV
    </ReviewProfileLink>.
  </p>;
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
      <ReviewProfileLink href="/account/application-preview/profile/cv" workspace={workspace}>
        {draft ? "Review approved work facts" : "Review work facts from a CV"}
      </ReviewProfileLink>
    </section>
  );
}
