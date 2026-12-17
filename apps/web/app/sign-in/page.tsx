import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { AuthScreenHeader } from "../auth-screen-header";
import styles from "../auth-screen.module.css";
import { AuthForm } from "./auth-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Sign in | Karera",
  robots: { index: false, follow: false },
};

export default async function SignInPage() {
  if (await getServerSession()) redirect("/account/assistant");

  return (
    <main className={styles.screen}>
      <AuthScreenHeader />
      <section aria-labelledby="karera-sign-in-heading">
        <AuthForm />
      </section>
    </main>
  );
}
