import Link from "next/link";
import { CopyAnswer } from "../copy-answer";
import type { ApprovedCvFacts } from "../profile/cv/facts";
import { reviewEmployerProject, type EmployerAnswerQuestion, type RequestedProjectDetail } from "./employer-answer";
import styles from "./greenhouse.module.css";

const detailLabels: Record<RequestedProjectDetail, string> = {
  problem: "Problem or goal",
  personal_work: "Your own work",
  outcome: "What actually improved",
};

export function EmployerAnswerReview({ questions, approved }: {
  questions: Array<EmployerAnswerQuestion & { id: string }>;
  approved: ApprovedCvFacts | null;
}) {
  const supported = questions.filter((question) => question.draftKind === "release_tool");
  return (
    <section className={styles.details} aria-labelledby="employer-answer-heading">
      <h2 id="employer-answer-heading">Draft for an employer question</h2>
      {supported.map((question) => {
        const review = reviewEmployerProject(question, approved);
        return (
          <div key={question.id}>
            <p><strong>{question.label}</strong></p>
            {review.state === "draft" ? <>
              <p>Source: {review.source.label.toLowerCase()}, copied without adding facts. This question still needs your review.</p>
              <div className={styles.answer}>
                <p>{review.answer}</p>
                <CopyAnswer label="employer question draft" value={review.answer} />
              </div>
              <ul aria-label="Evidence in your approved project contribution">
                {review.evidence.map(({ detail, quote }) => <li key={detail}><strong>{detailLabels[detail]}:</strong> “{quote}”</li>)}
              </ul>
              {review.gaps.length > 0 && <p>
                <strong>Still needs review:</strong> {review.gaps.map((detail) => detailLabels[detail]).join("; ")}.
                Karera did not add those details.
              </p>}
            </> : <p>No matching approved project fact. Karera left this question for you instead of guessing.</p>}
          </div>
        );
      })}
      <Link href="/account/application-preview/profile/cv" prefetch={false}>Review approved work facts</Link>
    </section>
  );
}
