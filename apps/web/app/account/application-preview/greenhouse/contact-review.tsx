import { ContextualReview } from "../contextual-review";
import { createHash } from "node:crypto";

import { ReviewProfileLink } from "../review-frame";
import { CopyAnswer } from "../copy-answer";
import { reviewCountLabel } from "../review-count-label";
import type { ApprovedCvFacts } from "../profile/cv/facts";
import { blankDraft, buildReview, applicationFields, type Answer, type ApplicationQuestion, type ApplicationDraft } from "./answers";
import { reviewEmployerProject, type EmployerAnswerQuestion } from "./employer-answer";
import { EmployerAnswerReview } from "./employer-answer-review";
import styles from "./greenhouse.module.css";
import {
  ApplicantGuidance, ApplicantReviewProgress, ApplicantReviewSession, GuidedQuestionNote, GuidedQuestionStatus,
} from "./applicant-guidance";
import { selectApplicantPrompts } from "./applicant-prompts";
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

export function ContactReview({ questions, approvedContact, approvedWork, officialUrl, ownerId, workspace = false, activeJob }: {
  questions: Array<ApplicationQuestion & EmployerAnswerQuestion>;
  approvedContact: ApplicationDraft | null;
  approvedWork: ApprovedCvFacts | null;
  officialUrl: string;
  ownerId: string;
  workspace?: boolean;
  activeJob?: { scope: string; title: string; partial: boolean };
}) {
  const { answers, ready, requiredOutstanding } = buildReview(questions, approvedContact ?? blankDraft);

  const prompts = selectApplicantPrompts(answers);
  const guidedIds = new Set(prompts.map(prompt => prompt.id));
  const scope = createHash("sha256").update(JSON.stringify([ownerId, officialUrl, questions, prompts])).digest("hex");
  const unverified = answers.filter((answer) => answer.requirementUnverified).length;
  // Keep drafts distinct from confirmed field matches. Evidence is derived on
  // the server from the current owner's facts whenever the review is opened.
  const projects = new Map(questions.filter(q => q.draftKind)
    .map(q => [q.id, reviewEmployerProject(q, approvedWork)] as const));
  const drafts = [...projects].filter(([, review]) => review.state === "draft");

  return (
    <ApplicantReviewSession key={scope}>
      <ApplicantGuidance prompts={prompts}
        outsideCount={requiredOutstanding - prompts.length} officialUrl={officialUrl} compact={workspace} title={activeJob?.title} />
      <section className={styles.details} aria-labelledby="contact-profile-heading">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="contact-profile-heading">Application profile</h2>
            <p>{approvedContact
              ? workspace ? "Supported fields use your approved details." : "Karera filled the supported fields in this preview from the profile details you approved."
              : workspace ? "No approved details yet." : "No application details approved. You can still review the employer’s questions here."}</p>
          </div>
          <ReviewProfileLink href="/account/application-preview/profile" workspace={workspace}>
            {approvedContact ? "Review approved details" : "Approve application details"}
          </ReviewProfileLink>
        </div>
      </section>

      <section aria-labelledby="live-questions-heading">
        <div className={styles.questionsHeader}>
          <h2 id="live-questions-heading">Application questions</h2>
          <ApplicantReviewProgress ready={ready} requiredOutstanding={requiredOutstanding} unverified={unverified}
            required={answers.filter(answer => answer.required && !answer.requirementUnverified).length} activeJob={activeJob} />
          {drafts.length > 0 && <p>
            <a href={`#greenhouse-review-${drafts[0][0]}`}>{drafts.length === 1 ? "Review 1 project draft" : `Review ${drafts.length} project drafts`}</a>
            {" "}· Drafts don’t count as auto-filled answers.
          </p>}
          <p>Only published questions are shown. Conditional requirements on the employer’s form may differ.</p>
          <RecheckQuestions workspace={workspace} />
        </div>
        <ContextualReview ownerId={ownerId} jobTitle={activeJob?.title} postingScope={activeJob?.scope} labels={questions.filter(q =>
          !q.suggest && !q.requirementUnverified && !q.applicantPrompt && projects.get(q.id)?.state !== "draft" &&
          q.controls?.length === 1 && ["text", "long text"].includes(q.controls[0].kind)
        ).map(q => q.label)} />
        <ol className={styles.questions}>
          {answers.map((answer) => {
            const project = projects.get(answer.id);
            const guided = guidedIds.has(answer.id);
            return (
              <li className={styles.question} key={answer.id}>
                <div className={styles.questionHeader}>
                  <h3 id={`greenhouse-review-${answer.id}`}>{answer.label}</h3>
                  {project?.state === "draft"
                    ? <span className={styles.projectBadge}>Draft for review</span>
                    : guided ? <GuidedQuestionStatus id={answer.id} />
                    : <span className={styles[answer.state]}>{states[answer.state]}</span>}
                </div>
                <p className={styles.requirement}>
                  {answer.requirementUnverified ? "Requirement not verified" : answer.required ? "Required" : "Optional"}
                  {answer.controls?.length ? ` · ${answer.controls.map(({ kind, choiceCount }) =>
                    choiceCount === undefined ? kind : `${kind} (${reviewCountLabel(choiceCount, "option")})`).join(" / ")}` : ""}
                </p>
                {answer.state === "ready" ? (
                  <div className={styles.answer}>
                    <FilledValue answer={answer} labelId={`greenhouse-review-${answer.id}`} />
                    <CopyAnswer key={answer.value} label={answer.label} value={answer.value} />
                  </div>
                ) : project ? <EmployerAnswerReview review={project} /> : guided
                  ? <GuidedQuestionNote id={answer.id} /> : <p>{answer.note}</p>}
              </li>
            );
          })}
        </ol>
      </section>
    </ApplicantReviewSession>
  );
}

