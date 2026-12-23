import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { ApplicationStoreError } from "@/server/applications/store";
import { applicationView } from "@/server/applications/view";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { llmConfigured } from "@/server/llm/client";

import { ApplicationReview } from "./review";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Review application | Karera" };

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const view = await applicationView(db, session.user.id, id).catch((error: unknown) => {
    if (error instanceof ApplicationStoreError && error.code === "not_found") notFound();
    throw error;
  });
  return <ApplicationReview initial={view} canDraft={llmConfigured()} />;
}
