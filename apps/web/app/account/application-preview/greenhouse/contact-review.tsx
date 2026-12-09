import Link from "next/link";

import { CopyAnswer } from "../copy-answer";
import { blankDraft, buildReview, type ApplicationQuestion, type ApplicationDraft } from "./answers";
import styles from "./greenhouse.module.css";

const states = {
  ready: "Ready to copy",
  missing: "Missing",
  invalid: "Check value",
  manual: "Answer on Greenhouse",
  optional: "Optional, blank",
};

export function ContactReview({ questions, approvedContact }: {
  questions: ApplicationQuestion[];
  approvedContact: ApplicationDraft | null;
}) {
  const { answers, ready, requiredOutstanding } = buildReview(questions, approvedContact ?? blankDraft);

  const unverified = answers.filter((answer) => answer.requirementUnverified).length;

  return (
    <>
      <section className={styles.details} aria-labelledby="contact-profile-heading">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="contact-profile-heading">Application profile</h2>
            <p>{approvedContact
              ? "Karera mapped the details you approved. Review each suggestion before copying it."
              : "No application details approved. You can still review the employer’s questions here."}</p>
          </div>
          <Link href="/account/application-preview/profile" prefetch={false}>
            {approvedContact ? "Review approved details" : "Approve application details"}
          </Link>
        </div>
      </section>
      <section aria-labelledby="live-questions-heading">
        <div className={styles.questionsHeader}>
          <h2 id="live-questions-heading">Application questions</h2>
          <p>{ready} ready to copy · {requiredOutstanding} required questions need attention{unverified ? ` · ${unverified} requirements to verify on Greenhouse` : ""}</p>
        </div>
        <ol className={styles.questions}>
          {answers.map((answer) => (
            <li className={styles.question} key={answer.id}>
              <div className={styles.questionHeader}>
                <h3>{answer.label}</h3>
                <span className={styles[answer.state]}>{states[answer.state]}</span>
              </div>
              <p className={styles.requirement}>
                {answer.requirementUnverified ? "Requirement not verified" : answer.required ? "Required" : "Optional"}
                {answer.controls?.length ? ` · ${answer.controls.map(({ kind, choiceCount }) =>
                  choiceCount === undefined ? kind : `${kind} (${choiceCount} options)`).join(" / ")}` : ""}
              </p>
              {answer.state === "ready" ? (
                <div className={styles.answer}>
                  <p>{answer.value}</p>
                  <CopyAnswer key={answer.value} label={answer.label} value={answer.value} />
                </div>
              ) : <p>{answer.note}</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
