import Link from "next/link";
import { CopyAnswer } from "../copy-answer";
import type { EmployerProjectReview, RequestedProjectDetail } from "./employer-answer";
import styles from "./greenhouse.module.css";

const detailLabels: Record<RequestedProjectDetail, string> = {
  problem: "Problem or goal",
  personal_work: "Your own work",
  outcome: "What actually improved",
};

export function EmployerAnswerReview({ review }: { review: EmployerProjectReview }) {
  return (
    <div className={styles.projectReview}>
      {review.state === "draft" ? <>
        <p><strong>{review.source.label}</strong> · Copied as written. Check it before using it.</p>
        <div className={styles.answer}>
          <p>{review.answer}</p>
          <CopyAnswer key={review.answer} label="employer question draft" value={review.answer} />
        </div>
        {review.gaps.length > 0 && <p className={styles.gaps}>
          <strong>Not in your approved fact:</strong> {review.gaps.map((detail) => detailLabels[detail]).join("; ")}.
        </p>}
        <details>
          <summary>Show supporting evidence</summary>
          <ul>
            {review.evidence.map(({ detail, quote }) => <li key={detail}><strong>{detailLabels[detail]}:</strong> “{quote}”</li>)}
          </ul>
        </details>
      </> : <p>No matching approved project fact. Karera left this answer blank.</p>}
      <Link href="/account/application-preview/profile/cv" prefetch={false}>Review approved work facts</Link>
    </div>
  );
}
