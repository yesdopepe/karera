import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { PageHeader } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { savedAnswers } from "@/server/db/schema";

import { SavedAnswerList } from "./saved-answer-list";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Saved answers | Karera" };

export default async function SavedAnswersPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const rows = await db.select({ id: savedAnswers.id, question: savedAnswers.question, answer: savedAnswers.answer, company: savedAnswers.company })
    .from(savedAnswers).where(eq(savedAnswers.userId, session.user.id)).orderBy(desc(savedAnswers.approvedAt), desc(savedAnswers.id)).limit(500);
  return <>
    <PageHeader back={{ href: "/account/applications", label: "Applications" }} title="Saved answers"
      description="Answers you asked Karera to remember. They are used when another form asks the same question, and you still review every form." />
    <SavedAnswerList initial={rows} />
  </>;
}
