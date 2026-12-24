import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { EmptyState, LinkButton } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { readConversation } from "@/server/chat/store";
import { db } from "@/server/db/client";
import { llmConfigured } from "@/server/llm/client";

import { chatHome } from "../../shell/destinations";
import { Chat } from "../chat";
import { firstNameOf } from "../links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chat | Karera" };

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const id = z.uuid().safeParse((await params).id);
  const chat = id.success ? await readConversation(db, session.user.id, id.data) : null;
  if (!chat) {
    return <div data-slot="chat-missing" className="mx-auto w-full max-w-180 px-4 pt-6"><EmptyState title="This chat no longer exists" action={<LinkButton href={chatHome} variant="primary">Start a new chat</LinkButton>}>
      It may have been deleted, or it belongs to another account.
    </EmptyState></div>;
  }
  return <Chat key={chat.id} id={chat.id} initial={chat} readAt={new Date().getTime()} configured={llmConfigured()} firstName={firstNameOf(session.user.name)} />;
}
