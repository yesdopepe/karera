import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { readCampaign } from "@/server/outreach/campaign-store";

import styles from "../pilot.module.css";
import { CampaignClient } from "./campaign-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Campaign dry run | Karera",
  robots: { index: false, follow: false },
};

export default async function CampaignPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const initial = await readCampaign(session.user.id);

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <Link href="/account">← Your account</Link>
        <p className={styles.eyebrow}>KARERA WORKSPACE</p>
        <h1>Outreach campaign dry run</h1>
        <p>Review a small batch of sample drafts and a follow-up plan. Approval saves a simulation receipt only. No mail goes out and nothing is scheduled.</p>
      </header>
      <CampaignClient initial={initial} />
    </main>
  );
}
