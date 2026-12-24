import type { Metadata } from "next";

import { AuthScreenHeader } from "@/app/auth-screen-header";
import styles from "@/app/home.module.css";
import { LinkButton, Notice } from "@/app/ui";

export const metadata: Metadata = { title: "Account deleted | Karera", robots: { index: false, follow: false } };

export default async function Goodbye({ searchParams }: { searchParams: Promise<{ google?: string | string[] }> }) {
  const { google } = await searchParams;
  return <div className={styles.page}>
    <AuthScreenHeader />
    <main className={styles.main}>
      <section className={styles.intro} aria-labelledby="goodbye-heading">
        <h1 id="goodbye-heading">Your account is deleted</h1>
        <p>Your CV, answers, chats, drafts and planned emails are gone. Emails and applications you already sent stay with the people who received them.</p>
        {google === "check" && <Notice tone="warning" title="Check your Google account">
          Google did not confirm that Karera’s access ended. Karera deleted its copy of the connection key. To be sure, open your Google account, go to connected apps and remove Karera.
        </Notice>}
        <div className={styles.actions}><LinkButton href="/">Go to the home page</LinkButton></div>
      </section>
    </main>
  </div>;
}
