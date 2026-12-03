import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import styles from "../auth-screen.module.css";
import { AuthForm } from "./auth-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Sign in | Karera",
  robots: { index: false, follow: false },
};

export default async function SignInPage() {
  if (await getServerSession()) redirect("/account");

  return (
    <main className={styles.screen}>
      <section className={styles.intro} aria-labelledby="karera-heading">
        <Link href="/" className={styles.brand}>Karera<span>.</span></Link>
        <div>
          <p className={styles.eyebrow}>CAREER WORKSPACE</p>
          <h1 id="karera-heading">Your next move, well prepared.</h1>
          <p>Sign in to your Karera account. Just looking around? The classroom demo uses sample data and does not require an account.</p>
        </div>
        <Link href="/demo" className={styles.secondaryLink}>Open classroom demo <span aria-hidden="true">↗</span></Link>
      </section>
      <section className={styles.panel} aria-label="Karera account access">
        <AuthForm />
      </section>
    </main>
  );
}
