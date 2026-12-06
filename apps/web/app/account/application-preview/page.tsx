import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { greenhouseFixture, sampleProfile } from "@/lib/application/greenhouse-fixture";
import { previewApplication } from "@/lib/application/preview";
import { getServerSession } from "@/server/auth/session";

import { CopyAnswer } from "./copy-answer";
import styles from "./preview.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Application filler preview | Karera",
  robots: { index: false, follow: false },
};

const labels = { ready: "Ready to review", missing: "Missing", skipped: "Optional, skipped", manual: "Needs manual input" };

export default async function ApplicationPreviewPage() {
  if (!(await getServerSession())) redirect("/sign-in");

  const preview = previewApplication(greenhouseFixture.fields, sampleProfile);

  return (
    <main className={styles.page} aria-labelledby="application-preview-title">
      <div className={styles.frame}>
        <Link className={styles.back} href="/account">← Back to account</Link>
        <p><Link className={styles.back} href="/account/application-preview/profile" prefetch={false}>Manage my approved application details</Link></p>
        <header className={styles.heading}>
          <p className={styles.eyebrow}>Karera · application filler</p>
          <h1 id="application-preview-title">Review sample answers</h1>
          <p>{greenhouseFixture.title} at {greenhouseFixture.employer} · Greenhouse-style practice form</p>
          <p className={styles.notice}>Sample profile and opening only. Karera does not access the employer’s form, upload documents, or submit anything.</p>
          <p><Link href="/account/leads">Find a live Greenhouse posting instead</Link></p>
        </header>
        <section aria-labelledby="field-preview-title">
          <div className={styles.summary}>
            <h2 id="field-preview-title">Field preview</h2>
            <p>{preview.ready} suggested answers · {preview.requiredOutstanding} required fields need attention</p>
          </div>
          <ul className={styles.fields}>
            {preview.rows.map((row) => (
              <li key={row.id} className={styles.field}>
                <div className={styles.fieldHeading}>
                  <h3>{row.label}</h3>
                  <span className={styles[row.status]}>{labels[row.status]}</span>
                </div>
                <p className={styles.required}>{row.required ? "Required" : "Optional"}</p>
                {row.status === "ready" ? (
                  <div className={styles.answerRow}>
                    <p>{row.value}</p>
                    <CopyAnswer label={row.label} value={row.value} />
                  </div>
                ) : <p>{row.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
