import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { llmConfigured } from "@/server/llm/client";

import { NewChat } from "./chat";
import { firstNameOf, movedLink } from "./links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New chat | Karera" };

export default async function NewChatPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const moved = movedLink(await searchParams);
  if (moved) redirect(moved);
  return <NewChat configured={llmConfigured()} firstName={firstNameOf(session.user.name)} />;
}
