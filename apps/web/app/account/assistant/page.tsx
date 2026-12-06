import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { isExternalLeadInterpretationAvailable } from "@/server/assistant/preview-provider";
import { getServerSession } from "@/server/auth/session";

import { Conversation } from "./conversation";
import styles from "./assistant.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Career assistant | Karera",
  robots: { index: false, follow: false },
};

export default async function AssistantPage() {
  if (!(await getServerSession())) redirect("/sign-in");
  const externalInterpretationAvailable = isExternalLeadInterpretationAvailable();

  return (
    <main className={styles.shell}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link href="/account">← Your account</Link>
          <span className={styles.pill}>{externalInterpretationAvailable ? "Optional OpenAI interpretation" : "Rule-based preview"}</span>
        </header>
        <div className={styles.hero}>
          <p className={styles.eyebrow}>Karera workspace</p>
          <h1>Career assistant</h1>
          <p>Talk through a job search, application, or outreach draft. I’ll ask what’s missing, then give you a place to review the next step.</p>
        </div>
        <Conversation externalInterpretationAvailable={externalInterpretationAvailable} />
      </div>
    </main>
  );
}
