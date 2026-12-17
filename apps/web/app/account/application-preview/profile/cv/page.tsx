import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import styles from "../../greenhouse/greenhouse.module.css";
import { WorkFactsReview } from "./work-facts-review";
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
          <p>Paste and review once. Karera saves only the short facts you approve, not your pasted CV text. Nothing is sent to an external provider or employer.</p>
        </header>
        <WorkFactsReview approved={approved} />
      </div>
    </main>
  );
}
