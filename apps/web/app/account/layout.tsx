import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getServerSession } from "@/server/auth/session";
import { listConversations } from "@/server/chat/store";
import { db } from "@/server/db/client";
import { logger } from "@/server/observability/logger";

import { Shell } from "./shell/shell";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Layouts are not re-rendered on every navigation, so each page and data
// function still checks the session itself.
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  // The menu can load again by itself. A page must not fail with it.
  const initial = await listConversations(db, session.user.id, { cursor: null, limit: 25 }).catch((error: unknown) => {
    logger.error("chat_list_failed", { error });
    return null;
  });
  return <Shell name={session.user.name} email={session.user.email} initial={initial}>{children}</Shell>;
}
