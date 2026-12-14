import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { getLeverApplicationForm } from "@/server/leads/lever-form";
import { getLeverPosting } from "@/server/leads/public-leads";

import { CopyAnswer } from "../../../copy-answer";
import styles from "../../../greenhouse/greenhouse.module.css";
import { getApprovedApplicationContact } from "../../../profile/persistence";
import { buildLeverContactChecklist } from "../../contact-checklist";
import { buildLeverFormReview } from "../../form-review";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Review Lever application questions | Karera",
  robots: { index: false, follow: false },
};

export default async function LeverReviewPage({ params }: { params: Promise<{ board: string; jobId: string }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  const { board, jobId } = await params;
  const result = await getLeverPosting(board, jobId);
  const [form, approved] = result.status === "ready"
    ? await Promise.all([getLeverApplicationForm(board, jobId), getApprovedApplicationContact(session.user.id)])
    : [null, null];
  const checklist = buildLeverContactChecklist(approved?.contact ?? null);
  const review = form?.status === "ready" ? buildLeverFormReview(form.questions, approved?.contact ?? null) : null;
  const profileLink = <Link href="/account/application-preview/profile" prefetch={false}>
    {approved ? "Review approved details" : "Approve contact details"}
  </Link>;

  return (
    <main className={styles.page} aria-labelledby="lever-review-title">
      <div className={styles.frame}>
        <nav className={styles.nav} aria-label="Application preparation navigation">
          <Link href="/account/leads">← Back to job leads</Link>
          <Link href="/account/application-preview">Practice with a sample form</Link>
        </nav>
        {result.status === "ready" ? (
          <>
            <header className={styles.hero}>
              <p className={styles.eyebrow}>Lever preparation · Verified public posting</p>
              <h1 id="lever-review-title">{result.posting.title}</h1>
              <p>{result.posting.company}{result.posting.location ? ` · ${result.posting.location}` : ""}</p>
              <a className={styles.jobLink} href={form?.status === "ready" ? form.url : result.posting.url} target="_blank" rel="noopener noreferrer">
                Open official Lever {form?.status === "ready" ? "form" : "posting"} <span aria-hidden="true">↗</span><span className={styles.srOnly}> (new tab)</span>
              </a>
            </header>
            {review ? (
              <section aria-labelledby="lever-form-heading">
                <div className={styles.questionsHeader}>
                  <h2 id="lever-form-heading">Employer questions from Lever’s public form</h2>
                  <p>{review.ready} ready to copy · {review.requiredOutstanding} confirmed required questions need review
                    {review.unverifiedCount > 0 && ` · ${review.unverifiedCount} requirements unverified`}</p>
                  <p>Karera reads the public form but never enters or submits anything. The form may reveal additional requirements after you interact with it.</p>
                  {profileLink}
                </div>
                <ol className={styles.questions}>
                  {review.answers.map((answer) => (
                    <li className={styles.question} key={answer.id}>
                      <div className={styles.questionHeader}>
                        <h3>{answer.label}</h3>
                        <span className={answer.value ? styles.ready : styles.manual}>
                          {answer.value ? "Ready to copy" : "Review on Lever"}
                        </span>
                      </div>
                      <p className={styles.requirement}>
                        {answer.requiredness === "required" ? "Required" : answer.requiredness === "optional" ? "Optional" : "Requirement unverified"}
                        {" · "}{answer.kind}{answer.choiceCount === undefined ? null : ` (${answer.choiceCount} options)`}
                      </p>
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
            <h1 id="lever-review-title">{result.status === "not_found" ? "Posting not available" : "Could not verify posting"}</h1>
            <p>{result.status === "not_found"
              ? "This listing may have closed or is not supported by Karera. Return to the leads list and choose another posting."
              : "The public Lever listing could not be checked. Try again later or return to the leads list."}</p>
          </header>
        )}
      </div>
    </main>
  );
}
