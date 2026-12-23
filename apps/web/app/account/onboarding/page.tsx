import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { getSavedResumeMetadata, resumeVaultEnabled } from "../application-preview/profile/resume/persistence";
import { FirstRun } from "./onboarding-client";
import { getSearchPreferences } from "./persistence";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up your search | Karera" };

export default async function OnboardingPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const [preferences, canSaveCv] = await Promise.all([
    getSearchPreferences(session.user.id),
    // Offer storage only for a first file. Replacing one is done in Settings.
    resumeVaultEnabled() && getSavedResumeMetadata(session.user.id).then((resume) => resume === null, () => false),
  ]);
  return <FirstRun existing={preferences} canSaveCv={canSaveCv} />;
}
