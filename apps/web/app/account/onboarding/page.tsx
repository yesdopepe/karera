import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { llmConfigured } from "@/server/llm/client";

import { getSavedResumeMetadata } from "../application-preview/profile/resume/persistence";
import { FirstRun } from "./onboarding-client";
import { getSearchPreferences } from "./persistence";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up your search | Karera" };

export default async function OnboardingPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const [preferences, resume] = await Promise.all([
    getSearchPreferences(session.user.id),
    getSavedResumeMetadata(session.user.id).catch(() => "unavailable" as const),
  ]);
  // Offer storage only for a first file. Replacing one is done in Settings.
  return <FirstRun existing={preferences} canSaveCv={resume === null} canSuggest={llmConfigured()} personName={session.user.name}
    savedCv={resume && resume !== "unavailable" ? { ...resume, updatedAt: resume.updatedAt.toISOString() } : null} />;
}
