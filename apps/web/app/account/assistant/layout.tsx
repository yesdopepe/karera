import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { VisuallyHidden } from "@/app/ui";
import { getAssistantIntentProviderName } from "@/server/assistant/openai-intent";
import { applicationRunsAvailable } from "@/server/assistant/runs/runtime";
import { savedChatRailStatus } from "@/server/assistant/saved-db";
import { getServerSession } from "@/server/auth/session";

import { getSearchPreferences } from "../onboarding/persistence";
import { ActiveApplicationProvider } from "./active-application-context";
import { Conversation } from "./conversation";
import styles from "./assistant.module.css";
import { InlineReviewProvider } from "./inline-review";
import { RankedApplicationEvidenceProvider } from "./ranked-application-evidence";
import { searchMessage } from "./search-message";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Assistant | Karera",
  robots: { index: false, follow: false },
};

export default async function AssistantLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const externalProvider = getAssistantIntentProviderName();
  const canAttachCv = process.env.KARERA_CHAT_CV_EXCERPT === "1" &&
    process.env.KARERA_APPLICATION_AGENT === "together" && !!process.env.KARERA_ASSISTANT_TOGETHER_API_KEY;
  const [savedChat, canRunTasks, preferences] = await Promise.all([
    savedChatRailStatus(session.user.id), applicationRunsAvailable(),
    // The chat still works without them.
    getSearchPreferences(session.user.id).catch(() => null),
  ]);

  return (
    <ActiveApplicationProvider>
      <RankedApplicationEvidenceProvider><InlineReviewProvider><div className={styles.shell}>
        <VisuallyHidden as="h1">Assistant</VisuallyHidden>
        <div id="career-conversation" className={styles.workspaceAnchor} tabIndex={-1}>
          <Conversation externalProvider={externalProvider} canSaveChat={savedChat.available} initiallyHasSavedChat={savedChat.hasCopy} canRunTasks={canRunTasks} canAttachCv={canAttachCv} savedSearch={preferences && searchMessage(preferences)} />
        </div>
        {children}
      </div></InlineReviewProvider></RankedApplicationEvidenceProvider>
    </ActiveApplicationProvider>
  );
}
