import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { SearchOnboarding } from "../../onboarding/onboarding-client";
import { getSearchPreferences } from "../../onboarding/persistence";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Job preferences | Karera" };

export default async function JobPreferencesPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  return <SearchOnboarding existing={await getSearchPreferences(session.user.id)} />;
}
