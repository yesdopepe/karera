import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getAssistantIntentProviderName } from "@/server/assistant/openai-intent";
import { applicationRunsAvailable } from "@/server/assistant/runs/runtime";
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
  const [canSaveChat, canRunTasks] = await Promise.all([savedChatIsAvailable(), applicationRunsAvailable()]);

  return (
    <main className={styles.shell}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link href="/account" className={styles.accountLink}><span aria-hidden="true">←</span> Your account</Link>
          <span className={styles.pill}>{externalProvider ? "Optional " + externalProvider + " interpretation" : "No external AI provider"}</span>
        </header>
        <div className={styles.hero}>
          <p className={styles.eyebrow}>Karera / Career workspace</p>
          <h1>Career assistant</h1>
          <p>Find roles, prepare applications, and review outreach drafts. You decide what goes out.</p>
          <div className={styles.heroMark} aria-hidden="true"><span>K</span></div>
        </div>
        <Conversation externalProvider={externalProvider} canSaveChat={canSaveChat} canRunTasks={canRunTasks} />
      </div>
    </main>
  );
}
