import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { DescriptionList, LinkButton, Notice, PageHeader, Section } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { providerName } from "@/server/jobs/boards";
import { readJob } from "@/server/jobs/search";
import { dimensions, languageLabel, valueLabel, vocabulary } from "@/server/jobs/vocabulary";

import { LocalTime } from "../../campaigns/local-time";
import { ReasonList } from "../reason-list";
import { dayLabel } from "../words";
import { DetailMarks } from "./detail-marks";
import styles from "./job.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Job | Karera" };

export default async function JobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const id = z.uuid().safeParse((await params).jobId);
  const job = id.success ? await readJob(db, session.user.id, id.data) : null;
  if (!job) notFound();

  const facts = job.facts ? [
    ...dimensions.map((dimension) => ({ term: vocabulary[dimension].label, value: job.facts?.[dimension] ? valueLabel(dimension, job.facts[dimension]) : null, quote: job.evidence[dimension] })),
    { term: "Language of the posting", value: job.language ? languageLabel(job.language) : null, quote: undefined },
  ] : null;

  return <>
    <PageHeader back={{ href: "/account/jobs", label: "Jobs" }} title={job.title}
      description={<p>{[job.company, job.location, job.department, job.commitment].filter(Boolean).join(" · ")}</p>}
      actions={<>
        {job.active && <LinkButton href={`/account/applications/new?job=${job.id}`} variant="primary">Prepare application</LinkButton>}
        <LinkButton href={`/account/outreach?job=${job.id}`}>Research company</LinkButton>
        <DetailMarks jobId={job.id} name={`${job.title} at ${job.company}`} initial={job.mark} />
      </>} />
    {!job.active && <Notice tone="warning" title="This job is closed">It is no longer on the company&apos;s job board. Karera last saw it on <LocalTime value={job.fetchedAt} />.</Notice>}
    {job.reasons.length > 0 && <Section id="job-reasons" title="How it fits you"><ReasonList reasons={job.reasons} /></Section>}
    <Section id="job-facts" title="Main facts" description={facts ? <p>Read from the posting by an AI model. Each fact has the words it comes from.</p> : undefined}>
      {facts ? <DescriptionList items={facts.map(({ term, value, quote }) => ({
        term, detail: value ? <>{value}{quote && <q className={styles.quote}>{quote}</q>}</> : <span className={styles.missing}>Not stated in the posting</span>,
      }))} /> : <p className={styles.missing}>Karera has not read the details of this posting yet. The full text is below.</p>}
    </Section>
    <Section id="job-text" title="Full posting"><div className={styles.posting}>{job.description || "The company published no description."}</div></Section>
    <Section id="job-source" title="Source">
      <DescriptionList items={[
        { term: "Original posting", detail: <a href={job.url} target="_blank" rel="noreferrer">{new URL(job.url).hostname} (opens in a new tab)</a> },
        { term: "Job board", detail: job.boardUrl ? <a href={job.boardUrl} target="_blank" rel="noreferrer">{job.company} on {providerName(job.provider)} (opens in a new tab)</a> : providerName(job.provider) },
        ...(job.postedAt ? [{ term: "Posted", detail: dayLabel(job.postedAt) }] : []),
        { term: "Fetched", detail: <LocalTime value={job.fetchedAt} /> },
      ]} />
    </Section>
  </>;
}
