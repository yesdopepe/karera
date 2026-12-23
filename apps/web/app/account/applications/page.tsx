import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { LinkButton, PageHeader } from "@/app/ui";
import { postingFromJob, postingUrls } from "@/server/applications/posting";
import { applicationList } from "@/server/applications/view";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { jobs } from "@/server/db/schema";
import { llmConfigured } from "@/server/llm/client";

import { Tracker } from "./tracker";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Applications | Karera" };

/** `?job=` with a saved job, or `?url=` with a posting link, fills in the start form. */
async function startLink({ job, url }: { job?: string | string[]; url?: string | string[] }): Promise<string> {
  if (typeof url === "string") return url.slice(0, 2_048);
  if (!z.uuid().safeParse(job).success) return "";
  const [row] = await db.select({ source: jobs.source, sourceJobId: jobs.sourceJobId, canonicalUrl: jobs.canonicalUrl }).from(jobs).where(eq(jobs.id, job as string)).limit(1);
  const posting = row ? postingFromJob(row) : null;
  return posting ? postingUrls(posting).posting : row?.canonicalUrl ?? "";
}

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const link = await startLink(await searchParams);
  const applications = await applicationList(db, session.user.id);
  return <>
    <PageHeader title="Applications" description="Karera fills in the employer’s form. You check it and decide whether it is sent."
      actions={<LinkButton href="/account/applications/saved-answers">Saved answers</LinkButton>} />
    <Tracker initial={applications} link={link} canDraft={llmConfigured()} />
  </>;
}
