import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import styles from "../auth-screen.module.css";
import entry from "../sign-in/entry.module.css";
import { ChatThemeButton } from "../chat-theme";
import { SignOutButton } from "./sign-out-button";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Your account | Karera",
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  return (
    <main className={styles.screen}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>Karera<span>.</span></Link>
        <ChatThemeButton />
      </header>
      <div className={entry.entry}>
        <h1>Your account</h1>
        <p className={entry.lead}>Open the career assistant to find roles, prepare applications, or review outreach.</p>
        <nav aria-label="Career tools" className={entry.workspaceActions}>
          <Link href="/account/assistant" className={styles.primary}>Open career workspace</Link>
          <ul className={entry.shortcuts}>
            <li><Link href="/account/leads">Find job leads</Link></li>
            <li><Link href="/account/assistant?review=application">Preview application answers</Link></li>
            <li><Link href="/account/application-preview/profile">Manage application facts</Link></li>
            <li><Link href="/account/outreach">Review source-backed outreach</Link></li>
          </ul>
        </nav>
        <section className={entry.session} aria-labelledby="session-heading">
          <h2 id="session-heading">Signed in</h2>
          <dl className={styles.accountDetails}>
            <div><dt>Email address</dt><dd>{session.user.email}</dd></div>
          </dl>
          <SignOutButton />
        </section>
      </div>
    </main>
  );
}
