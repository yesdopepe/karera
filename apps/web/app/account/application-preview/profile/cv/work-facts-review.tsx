import styles from "../../greenhouse/greenhouse.module.css";
import { withdrawCvFacts } from "./actions";
import { CvReview } from "./cv-review";
import type { ApprovedCvFacts } from "./facts";

export function WorkFactsReview({ approved, embedded = false }: { approved: ApprovedCvFacts | null; embedded?: boolean }) {
  return <>
    {approved && <p role="status">Reviewed work facts are approved for reuse.</p>}
    <CvReview key={approved?.approvedAt ?? "empty"} embedded={embedded} saved={approved?.facts ?? null} />
    {approved && (
      <section className={styles.details} aria-labelledby="remove-cv-heading">
        <h2 id="remove-cv-heading">Stop reuse</h2>
        <p>Remove approved work facts without changing your contact details or other profile data.</p>
        <form action={withdrawCvFacts.bind(null, embedded)}>
          <button className={styles.clear} type="submit">Remove approved work facts</button>
        </form>
      </section>
    )}
  </>;
}
