import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import styles from "../../greenhouse/greenhouse.module.css";
import { withdrawCvFacts } from "./actions";
import { CvReview } from "./cv-review";
import { getApprovedCvFacts } from "./persistence";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Review CV facts | Karera",
  robots: { index: false, follow: false },
};

export default async function CvFactsPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const approved = await getApprovedCvFacts(session.user.id);

  return (
    <main className={styles.page} aria-labelledby="cv-facts-heading">
      <div className={styles.frame}>
        <nav className={styles.nav} aria-label="CV facts navigation">
          <Link href="/account/application-preview/profile">← Back to application profile</Link>
          <Link href="/account/leads">Find job leads</Link>
        </nav>
        <header className={styles.hero}>
          <p className={styles.eyebrow}>Application review · Private CV intake</p>
          <h1 id="cv-facts-heading">Review work facts from your CV</h1>
          <p>Open a CV locally or paste a work excerpt. With your consent, Together AI receives only the excerpt shown below. Karera saves only the facts you separately approve and sends nothing to an employer.</p>
        </header>
        {approved && <p role="status">Reviewed work facts are approved for reuse.</p>}
        <CvReview key={approved?.approvedAt ?? "empty"} saved={approved?.facts ?? null} />
        {approved && (
          <section className={styles.details} aria-labelledby="remove-cv-heading">
            <h2 id="remove-cv-heading">Stop reuse</h2>
            <p>Remove approved work facts without changing your contact details or other profile data.</p>
            <form action={withdrawCvFacts}>
              <button className={styles.clear} type="submit">Remove approved work facts</button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
