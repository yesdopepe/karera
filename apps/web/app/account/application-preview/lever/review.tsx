import { ContextualReview } from "../contextual-review";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { getLeverApplicationForm } from "@/server/leads/lever-form";
import { getLeverPosting } from "@/server/leads/public-leads";

import { RegisterActiveApplication } from "../../assistant/active-application-context";
import { InlineReviewCard } from "../../assistant/inline-review";
import { ApplicationReviewFrame, ReviewProfileLink } from "../review-frame";
import { CopyAnswer } from "../copy-answer";
import { reviewCountLabel } from "../review-count-label";
import styles from "../greenhouse/greenhouse.module.css";
import { getApprovedApplicationContact } from "../profile/persistence";
import { buildLeverContactChecklist } from "./contact-checklist";
import { buildLeverFormReview } from "./form-review";
import nextStyles from "./next-required.module.css";

function questionAnchor(id: string) {
  return `lever-question-${id}`;
}

export async function LeverReview({ board, jobId, workspace = false, activeScope }: { board: string; jobId: string; workspace?: boolean; activeScope?: string }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  const Title = workspace ? "h2" : "h1";
  const result = await getLeverPosting(board, jobId);
  const [form, approved] = result.status === "ready"
    ? await Promise.all([getLeverApplicationForm(board, jobId), getApprovedApplicationContact(session.user.id)])
    : [null, null];
  const checklist = buildLeverContactChecklist(approved?.contact ?? null);
  const review = form?.status === "ready" ? buildLeverFormReview(form.questions, approved?.contact ?? null) : null;
  const officialUrl = result.status === "ready"
    ? form?.status === "ready" ? form.url : result.posting.url
    : undefined;
  const profileLink = <ReviewProfileLink href="/account/application-preview/profile" workspace={workspace}>
    {approved ? "Review approved details" : "Approve contact details"}
  </ReviewProfileLink>;

  const unavailableTitle = result.status === "not_found" ? "Posting not available" : "Could not verify posting";
  const unavailableMessage = result.status === "not_found"
    ? "This listing may have closed or is not supported by Karera. Return to the leads list and choose another posting."
    : "The public Lever listing could not be checked. Try again later or return to the leads list.";

  return (
    <ApplicationReviewFrame titleId="lever-review-title" navigationLabel="Application preparation navigation" workspace={workspace}>
      {result.status === "ready" ? (
        <>
          {activeScope && <RegisterActiveApplication scope={activeScope} title={result.posting.title}
            progress={review ? {
              ready: review.ready,
              required: review.knownRequired,
              confirmed: 0,
              outstanding: review.requiredOutstanding,
              unverified: review.unverifiedCount,
            } : null} />}
          {workspace && <InlineReviewCard title={result.posting.title}>
            <div className={nextStyles.summary}>
              <p>{result.posting.company}{result.posting.location ? ` · ${result.posting.location}` : ""}</p>
              {review ? <>
                <p>{review.ready} ready to copy
                  {review.unverifiedCount > 0 && ` · ${reviewCountLabel(review.unverifiedCount, "requirement")} unverified`}</p>
                {review.nextRequired ? <p>Next required on Lever: <strong>{review.nextRequired.label}</strong>
                  {` (${review.requiredOutstanding} of ${review.knownRequired} required unanswered)`}</p>
                  : <p>{review.knownRequired ? "Known required answers are ready to copy." : "No required questions could be confirmed."}</p>}
              </> : <p>Karera couldn’t verify this form’s questions. Check the official posting.</p>}
              <p>Nothing entered or submitted.</p>
              {officialUrl && <p>
                <a href={officialUrl} target="_blank" rel="noopener noreferrer">Continue on Lever (new tab)</a><br />
                Review and submit on the employer’s site.
              </p>}
            </div>
          </InlineReviewCard>}
          <header className={styles.hero}>
            <p className={styles.eyebrow}>Lever preparation · Verified public posting</p>
            <Title id="lever-review-title">{result.posting.title}</Title>
            <p>{result.posting.company}{result.posting.location ? ` · ${result.posting.location}` : ""}</p>
            <a className={styles.jobLink} href={officialUrl} target="_blank" rel="noopener noreferrer">
              Open official Lever {form?.status === "ready" ? "form" : "posting"} <span aria-hidden="true">↗</span><span className={styles.srOnly}> (new tab)</span>
            </a>
          </header>
          {review ? (
            <section aria-labelledby="lever-form-heading">
              <section className={`${styles.details} ${nextStyles.next}`} aria-labelledby="lever-next-heading">
                <h2 id="lever-next-heading">Application checklist</h2>
                <p>{review.ready} ready to copy{review.unverifiedCount > 0 && (
                  ` · ${review.unverifiedCount} ${review.unverifiedCount === 1 ? "requirement" : "requirements"} unverified`
                )}</p>
                {review.nextRequired ? <>
                  <p>{review.requiredOutstanding} of {review.knownRequired} known required {review.knownRequired === 1 ? "question" : "questions"} {review.requiredOutstanding === 1 ? "still needs" : "still need"} your answer.</p>
                  <a className={nextStyles.jump} href={`#${questionAnchor(review.nextRequired.id)}`}>
                    <small>Go to the next required question</small>
                    <strong>{review.nextRequired.label}</strong>
                  </a>
                </> : <p>{review.knownRequired
                  ? "Answers are ready to copy for the known required questions."
                  : "No required questions could be confirmed from this public form."}</p>}
                <p>Nothing is entered or submitted. Check Lever for any other requirements.</p>
              </section>
              <div className={styles.questionsHeader}>
                <h2 id="lever-form-heading">Employer questions from Lever’s public form</h2>
                {profileLink}
              </div>
              <ContextualReview ownerId={session.user.id} jobTitle={result.posting.title} postingScope={activeScope} labels={review.answers.filter(q =>
                !q.mapping && q.requiredness !== "unverified" && (q.kind === "text" || q.kind === "long text")
              ).map(q => q.label)} />
              <ol className={styles.questions}>
                {review.answers.map((answer) => (
                  <li className={styles.question} key={answer.id}>
                    <div className={styles.questionHeader}>
                      <h3 id={questionAnchor(answer.id)} className={nextStyles.target} tabIndex={-1}>{answer.label}</h3>
                      <span className={answer.value ? styles.ready : answer.requiredness === "optional" ? styles.optional : styles.manual}>
                        {answer.value ? "Ready to copy" : answer.requiredness === "optional" ? "Optional, blank"
                          : answer.requiredness === "unverified" ? "Check on Lever" : "Answer on Lever"}
                      </span>
                    </div>
                    <p className={styles.requirement}>
                      {answer.requiredness === "required" ? "Required" : answer.requiredness === "optional" ? "Optional" : "Requirement unverified"}
                      {" · "}{answer.kind}{answer.choiceCount === undefined ? null : ` (${reviewCountLabel(answer.choiceCount, "option")})`}
                    </p>
                    {answer.id === review.nextRequired?.id && form?.status === "ready" && (
                      <a className={nextStyles.official} href={form.url} target="_blank" rel="noopener noreferrer">Open Lever to answer (new tab)</a>
                    )}
                    {answer.expectedYear && <p>{answer.value
                      ? "Expected graduation only. This does not indicate a completed degree."
                      : "Your expected graduation year could not be matched safely. Check the current options on Lever."}</p>}
                    {answer.value && <div className={styles.answer}>
                      <p>{answer.value}</p>
                      <CopyAnswer key={answer.value} label={answer.label} value={answer.value} />
                    </div>}
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <>
              <section className={styles.details} aria-labelledby="lever-form-heading">
                <h2 id="lever-form-heading">Verify the form on Lever</h2>
                <p>Karera could not verify the hosted form’s questions. Check the official posting for the current form, uploads, consent and eligibility requirements.</p>
              </section>
              <section aria-labelledby="lever-contact-heading">
                <div className={styles.questionsHeader}>
                  <h2 id="lever-contact-heading">Generic contact checklist</h2>
                  <p>These are not verified employer fields. Copy only the details you want to use, from your approved application profile.</p>
                  {profileLink}
                </div>
                <ul className={styles.questions}>
                  {checklist.map((item) => (
                    <li className={styles.question} key={item.id}>
                      <div className={styles.questionHeader}>
                        <h3>{item.label}</h3>
                        <span className={item.value ? styles.ready : styles.optional}>
                          {item.value ? "Ready to copy" : "No approved value"}
                        </span>
                      </div>
                      {item.value && <div className={styles.answer}>
                        <p>{item.value}</p>
                        <CopyAnswer key={item.value} label={item.label} value={item.value} />
                      </div>}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </>
      ) : (
        <header className={styles.hero}>
          <p className={styles.eyebrow}>Lever preparation</p>
          <Title id="lever-review-title">{unavailableTitle}</Title>
          <p>{unavailableMessage}</p>
          {workspace && <InlineReviewCard title={unavailableTitle}><p>{unavailableMessage}</p></InlineReviewCard>}
        </header>
      )}
    </ApplicationReviewFrame>
  );
}

