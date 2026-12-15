import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { getGreenhouseQuestions } from "@/server/leads/greenhouse-questions";

import { InlineReviewCard } from "../../assistant/inline-review";
import { ApplicationReviewFrame } from "../review-frame";
import { experienceDryRun } from "../profile/cv/facts";
import { getApprovedCvFacts } from "../profile/cv/persistence";
import { getApprovedApplicationContact } from "../profile/persistence";
import { ContactReview } from "./contact-review";
import { ExperienceReview } from "./experience-review";
import styles from "./greenhouse.module.css";

const empty = {
  not_found: {
    title: "Posting not available",
    message: "This posting may have closed or is no longer in Karera’s Greenhouse feeds. Return to the leads list and choose an open posting.",
  },
  unavailable: {
    title: "Could not load questions",
    message: "The posting’s public questions are temporarily unavailable. Reload this page later or pick another posting.",
  },
  no_questions: {
    title: "No public questions available",
    message: "Greenhouse did not return questions for this posting. Open the official posting from the leads list to review its form directly.",
  },
};

export async function GreenhouseReview({ jobId, workspace = false, activeScope }: { jobId: string; workspace?: boolean; activeScope?: string }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  const Title = workspace ? "h2" : "h1";
  const result = await getGreenhouseQuestions(jobId);
  const state = result.status === "ready"
    ? (result.questions.length ? null : empty.no_questions)
    : empty[result.status];

  const [approved, cvFacts] = result.status === "ready" && !state
    ? await Promise.all([
        getApprovedApplicationContact(session.user.id),
        getApprovedCvFacts(session.user.id),
      ])
    : [null, null];

  return (
    <ApplicationReviewFrame titleId="greenhouse-review-title" navigationLabel="Application review navigation" workspace={workspace}>
      {result.status === "ready" && !state ? (
        <>
          <header className={styles.hero}>
            <p className={styles.eyebrow}>Greenhouse · Application review</p>
            <Title id="greenhouse-review-title">{result.title}</Title>
            <p>{workspace
              ? "Suggested from approved details. Nothing submitted."
              : "Karera fills this review copy from approved details. It never writes to the official form, uploads documents, or submits your application."}</p>
            <a className={styles.jobLink} href={result.url} target="_blank" rel="noopener noreferrer">
              Open official Greenhouse posting <span aria-hidden="true">↗︎</span><span className={styles.srOnly}> (new tab)</span>
            </a>
          </header>
          {result.coreMetadataUnavailable &&
            <p>Greenhouse published additional questions but didn’t provide the main question list. Check the official form for the rest.</p>}
          <ContactReview questions={result.questions} approvedContact={approved?.contact ?? null} approvedWork={cvFacts} officialUrl={result.url} ownerId={session.user.id} workspace={workspace}
            activeJob={activeScope ? { scope: activeScope, title: result.title, partial: result.coreMetadataUnavailable === true } : undefined} />
          {!result.questions.some((question) => question.draftKind) &&
            <ExperienceReview draft={experienceDryRun(cvFacts)} workspace={workspace} />}
        </>
      ) : (
        <header className={styles.hero}>
          <InlineReviewCard><p>{state?.title ?? empty.no_questions.title}. Check the full review for details.</p></InlineReviewCard>
          <p className={styles.eyebrow}>Application review · Greenhouse</p>
          <Title id="greenhouse-review-title">{state?.title ?? empty.no_questions.title}</Title>
          <p>{state?.message ?? empty.no_questions.message}</p>
        </header>
      )}
    </ApplicationReviewFrame>
  );
}
