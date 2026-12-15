import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { getAssistantIntentProviderName } from "@/server/assistant/openai-intent";
import { applicationRunsAvailable } from "@/server/assistant/runs/runtime";
import { savedChatIsAvailable } from "@/server/assistant/saved-db";
import { getServerSession } from "@/server/auth/session";

import { ActiveApplicationProvider } from "./active-application-context";
import { Conversation } from "./conversation";
import styles from "./assistant.module.css";
import { ChatShell } from "./chat-shell";
import { InlineReviewProvider } from "./inline-review";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Career assistant | Karera",
  robots: { index: false, follow: false },
};

export default async function AssistantLayout({ children }: { children: ReactNode }) {
  if (!(await getServerSession())) redirect("/sign-in");
  const externalProvider = getAssistantIntentProviderName();
  const [canSaveChat, canRunTasks] = await Promise.all([savedChatIsAvailable(), applicationRunsAvailable()]);

  return (
    <ActiveApplicationProvider>
      <InlineReviewProvider><ChatShell>
        <div id="career-conversation" className={styles.workspaceAnchor} tabIndex={-1}>
          <Conversation externalProvider={externalProvider} canSaveChat={canSaveChat} canRunTasks={canRunTasks} />
        </div>
        {children}
      </ChatShell></InlineReviewProvider>
    </ActiveApplicationProvider>
  );
}
