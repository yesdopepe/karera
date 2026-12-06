import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getAssistantIntentProviderName } from "@/server/assistant/openai-intent";
import { savedChatIsAvailable } from "@/server/assistant/saved-db";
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
  const externalProvider = getAssistantIntentProviderName();
  const canSaveChat = await savedChatIsAvailable();

  return (
    <main className={styles.shell}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link href="/account">← Your account</Link>
          <span className={styles.pill}>{externalProvider ? "Optional " + externalProvider + " interpretation" : "Rule-based preview"}</span>
        </header>
        <div className={styles.hero}>
          <p className={styles.eyebrow}>Karera workspace</p>
          <h1>Career assistant</h1>
          <p>Talk through a job search, application, or outreach draft. I’ll ask what’s missing, then give you a place to review the next step.</p>
        </div>
        <Conversation externalProvider={externalProvider} canSaveChat={canSaveChat} />
      </div>
    </main>
  );
}
