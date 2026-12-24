import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { jobSources, profileFit } from "@/server/jobs/overview";
import { jobListInput, listJobs } from "@/server/jobs/search";
import { getPreferences } from "@/server/preferences/learn";

import { readFilter } from "./filter-url";
import { JobsWorkspace } from "./jobs-workspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Jobs | Karera" };

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const filter = readFilter(await searchParams);
  const userId = session.user.id;
  // First the answers: a waiting one changes the order of the list.
  const preferences = await getPreferences(db, userId);
  const [page, sources, fit] = await Promise.all([listJobs(db, userId, jobListInput.parse(filter)), jobSources(db), profileFit(db, userId)]);
  return <JobsWorkspace initial={{ filter, page, preferences, sources, fit }} />;
}
