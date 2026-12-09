import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { OutreachPilot, OutreachResearch } from "./pilot-client";
import styles from "./pilot.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Outreach pilot | Karera",
  robots: { index: false, follow: false },
};

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  if (!(await getServerSession())) redirect("/sign-in");
  const { draft } = await searchParams;
  const initialId = typeof draft === "string" && /^[0-9a-f-]{36}$/i.test(draft) ? draft : null;
  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <Link href="/account">← Your account</Link>
        <p className={styles.eyebrow}>KARERA WORKSPACE</p>
        <h1>Outreach pilot</h1>
        <p>Review a research-backed sample draft for ikas. Approving it saves a receipt to your account. No email is sent.</p>
      </header>
      <OutreachPilot initialId={initialId} />
      <OutreachResearch />
    </main>
  );
}
