import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import styles from "../auth-screen.module.css";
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
      <section className={styles.intro} aria-labelledby="account-heading">
        <Link href="/" className={styles.brand}>Karera<span>.</span></Link>
        <div>
          <p className={styles.eyebrow}>CAREER WORKSPACE</p>
          <h1 id="account-heading">Your account</h1>
          <p>You’re signed in to Karera. The classroom demo is separate and does not use your account data.</p>
        </div>
        <Link href="/demo" className={styles.secondaryLink}>Open classroom demo <span aria-hidden="true">↗</span></Link>
      </section>
      <section className={styles.panel} aria-labelledby="session-heading">
        <div className={styles.formWrap}>
          <p className={styles.eyebrow}>ACTIVE SESSION</p>
          <h2 id="session-heading">Welcome, {session.user.name || "Karera user"}.</h2>
          <dl className={styles.accountDetails}>
            <div><dt>Signed-in email</dt><dd>{session.user.email}</dd></div>
          </dl>
          <nav aria-label="Career tools" className={styles.accountTools}>
            <p><Link href="/account/assistant">Chat with Karera</Link></p>
            <p><Link href="/account/leads">Find job leads</Link></p>
            <p><Link href="/account/application-preview/profile">Manage application facts</Link></p>
            <p><Link href="/account/application-preview">Preview application answers</Link></p>
            <p><Link href="/account/outreach/campaign">Review a campaign dry run</Link></p>
            <p><Link href="/account/outreach">Open the outreach pilot</Link></p>
          </nav>
          <SignOutButton />
        </div>
      </section>
    </main>
  );
}
