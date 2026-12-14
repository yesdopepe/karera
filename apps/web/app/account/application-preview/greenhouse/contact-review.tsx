import Link from "next/link";

import { CopyAnswer } from "../copy-answer";
import { blankDraft, buildReview, applicationFields, type Answer, type ApplicationQuestion, type ApplicationDraft } from "./answers";
import styles from "./greenhouse.module.css";
import { RecheckQuestions } from "./recheck-questions";

const states = {
  ready: "Auto-filled",
  missing: "Missing",
  invalid: "Check value",
  manual: "Answer on Greenhouse",
  optional: "Optional, blank",
};

// These are display controls, not a submission form. They have no name,
// employer action, editable value, or file input.
function FilledValue({ answer, labelId }: { answer: Extract<Answer, { state: "ready" }>; labelId: string }) {
  const { suggest, value } = answer;
  if (suggest === "residenceCountry") {
    return <select aria-labelledby={labelId} disabled value={value}>
      <option value={value}>{value}</option>
    </select>;
  }
  return <input aria-labelledby={labelId} type={suggest ? applicationFields[suggest].type : "text"}
    value={value} readOnly autoComplete="off" />;
}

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
              ? "Karera filled the supported fields in this preview from the profile details you approved."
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
          <p>{ready} auto-filled · {requiredOutstanding} required {requiredOutstanding === 1 ? "question needs" : "questions need"} attention{unverified ? ` · ${unverified} requirements to verify on Greenhouse` : ""}</p>
          <p>Only published questions are shown. Conditional requirements on the employer’s form may differ.</p>
          <RecheckQuestions />
        </div>
        <ol className={styles.questions}>
          {answers.map((answer) => (
            <li className={styles.question} key={answer.id}>
              <div className={styles.questionHeader}>
                <h3 id={`greenhouse-review-${answer.id}`}>{answer.label}</h3>
                <span className={styles[answer.state]}>{states[answer.state]}</span>
              </div>
              <p className={styles.requirement}>
                {answer.requirementUnverified ? "Requirement not verified" : answer.required ? "Required" : "Optional"}
                {answer.controls?.length ? ` · ${answer.controls.map(({ kind, choiceCount }) =>
                  choiceCount === undefined ? kind : `${kind} (${choiceCount} options)`).join(" / ")}` : ""}
              </p>
              {answer.state === "ready" ? (
                <div className={styles.answer}>
                  <FilledValue answer={answer} labelId={`greenhouse-review-${answer.id}`} />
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
