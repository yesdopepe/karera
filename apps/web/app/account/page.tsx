import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { AuthScreenHeader } from "../auth-screen-header";
import styles from "../auth-screen.module.css";
import { AccountTools } from "./account-tools";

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
      <AuthScreenHeader />
      <AccountTools email={session.user.email} />
    </main>
  );
}
