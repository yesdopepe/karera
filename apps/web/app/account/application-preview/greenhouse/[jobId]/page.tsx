import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { getGreenhouseQuestions } from "@/server/leads/greenhouse-questions";

import { experienceDryRun } from "../../profile/cv/facts";
import { getApprovedCvFacts } from "../../profile/cv/persistence";
import { getApprovedApplicationContact } from "../../profile/persistence";
import { ContactReview } from "../contact-review";
import { ExperienceReview } from "../experience-review";
import styles from "../greenhouse.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Review Greenhouse application | Karera",
  robots: { index: false, follow: false },
};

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

export default async function GreenhouseReviewPage({ params }: { params: Promise<{ jobId: string }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  const { jobId } = await params;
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
    <main className={styles.page} aria-labelledby="greenhouse-review-title">
      <div className={styles.frame}>
        <nav className={styles.nav} aria-label="Application review navigation">
          <Link href="/account/leads">← Back to job leads</Link>
          <Link href="/account/application-preview">Practice with a sample form</Link>
        </nav>
        {result.status === "ready" && !state ? (
          <>
            <header className={styles.hero}>
              <p className={styles.eyebrow}>Application review · Live Greenhouse questions</p>
              <h1 id="greenhouse-review-title">{result.title}</h1>
              <p>Karera fills this review copy from approved details. It never writes to the official form, uploads documents, or submits your application.</p>
              <a className={styles.jobLink} href={result.url} target="_blank" rel="noopener noreferrer">
                Open official Greenhouse posting <span aria-hidden="true">↗</span><span className={styles.srOnly}> (new tab)</span>
              </a>
            </header>
            {!result.questions.some((question) => question.draftKind) &&
              <ExperienceReview draft={experienceDryRun(cvFacts)} />}
            {result.coreMetadataUnavailable &&
              <p>Greenhouse published additional questions but didn’t provide the main question list. Check the official form for the rest.</p>}
            <ContactReview questions={result.questions} approvedContact={approved?.contact ?? null} approvedWork={cvFacts} officialUrl={result.url} ownerId={session.user.id} />
          </>
        ) : (
          <header className={styles.hero}>
            <p className={styles.eyebrow}>Application review · Greenhouse</p>
            <h1 id="greenhouse-review-title">{state?.title ?? empty.no_questions.title}</h1>
            <p>{state?.message ?? empty.no_questions.message}</p>
          </header>
        )}
      </div>
    </main>
  );
}
