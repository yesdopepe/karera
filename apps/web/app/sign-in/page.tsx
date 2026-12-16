import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import styles from "../auth-screen.module.css";
import { ChatThemeButton } from "../chat-theme";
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
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>Karera<span>.</span></Link>
        <ChatThemeButton />
      </header>
      <section aria-labelledby="karera-sign-in-heading">
        <AuthForm />
      </section>
    </main>
  );
}
