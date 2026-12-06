import Link from "next/link";
import { CopyAnswer } from "../copy-answer";
import type { ApprovedCvFacts } from "../profile/cv/facts";
import { draftEmployerProject, type EmployerAnswerQuestion } from "./employer-answer";
import styles from "./greenhouse.module.css";

export function EmployerAnswerReview({ questions, approved }: {
  questions: Array<EmployerAnswerQuestion & { id: string }>;
  approved: ApprovedCvFacts | null;
}) {
  const supported = questions.filter((question) => question.draftKind === "release_tool");
  return (
    <section className={styles.details} aria-labelledby="employer-answer-heading">
      <h2 id="employer-answer-heading">Draft for an employer question</h2>
      {supported.map((question) => {
        const draft = draftEmployerProject(question, approved);
        return (
          <div key={question.id}>
            <p><strong>{question.label}</strong></p>
            {draft ? <>
              <p>Source: your approved project contribution, copied without adding facts. Check that it covers the problem, your own work and the outcome. This question still needs your review.</p>
              <div className={styles.answer}>
                <p>{draft}</p>
                <CopyAnswer label="employer question draft" value={draft} />
              </div>
            </> : <p>No matching approved project fact. Karera left this question for you instead of guessing.</p>}
          </div>
        );
      })}
      <Link href="/account/application-preview/profile/cv" prefetch={false}>Review approved work facts</Link>
    </section>
  );
}
