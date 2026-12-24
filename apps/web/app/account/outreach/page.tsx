import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { PageHeader, RecordItem, RecordList, Section, StatusTag } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { findJob, savedJobs } from "@/server/research/evidence-store";
import { listResearch } from "@/server/research/research";

import { StartForm } from "./start-form";
import { researchStatus } from "./wording";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Companies | Karera",
  robots: { index: false, follow: false },
};

export default async function Page({ searchParams }: { searchParams: Promise<{ job?: string | string[] }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const jobId = z.uuid().safeParse((await searchParams).job);
  const [job, saved, recent] = await Promise.all([
    jobId.success ? findJob(db, jobId.data) : null, savedJobs(db, session.user.id), listResearch(db, session.user.id),
  ]);
  return <>
    <PageHeader title="Companies" description="Karera reads a company's own website, shows what it found with sources, and helps you write a short email. Nothing is sent from this page." />
    <StartForm initialJob={job} savedJobs={saved} />
    {recent.length > 0 && <Section id="recent" title="Your companies">
      <RecordList label="Your companies">
        {recent.map((item) => {
          const status = researchStatus(item.status);
          return <RecordItem key={item.id} title={item.title} href={"/account/outreach/" + item.id} status={<StatusTag tone={status.tone}>{status.label}</StatusTag>}
            meta={[item.roleTitle, new Date(item.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })].filter(Boolean).join(" · ")} />;
        })}
      </RecordList>
    </Section>}
  </>;
}
