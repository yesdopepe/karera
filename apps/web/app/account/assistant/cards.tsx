"use client";

import { Building2Icon, EllipsisIcon, ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, LinkButton, StatusTag } from "@/app/ui";
import { ApprovalCard, QuestionChoices, ResultItem, ResultList, SourceLink } from "@/app/ui/chat";
import { Button as BaseButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ChatAction } from "@/server/chat/contract";
import type { Card, ChatJob, ChatRecords, ResearchRecord } from "@/server/chat/view";

import { LocalTime } from "../campaigns/local-time";
import { applicationCard, applicationTitle, campaignCard, researchLine, type RecordCard } from "./words";

export type OpenRecord = { kind: "application" | "campaign" | "research"; id: string };
export type CardActions = {
  open: (record: OpenRecord) => void;
  press: (action: ChatAction, words: string) => void;
  decline: (turnId: string) => Promise<void>;
};
type CardProps = {
  card: Card;
  stepId: string;
  records: ChatRecords;
  /** The newest place this subject is shown. Older ones are a single line. */
  full: boolean;
  /** Set while this turn waits for the decision on this record. */
  waitingTurn: string | null;
  busy: boolean;
  actions: CardActions;
};

export function CardView({ card, stepId, records, full, waitingTurn, busy, actions }: CardProps) {
  switch (card.type) {
    case "jobs": return <Jobs card={card} busy={busy} press={actions.press} />;
    case "question": return <QuestionChoices question={card.text} lead={card.why} choices={card.choices} chosen={card.chosen ?? undefined} disabled={busy || !full}
      onChoose={(id) => {
        const choice = card.choices.find((item) => item.id === id);
        if (choice) actions.press({ type: "answer_question", stepId, questionId: card.questionId, answer: choice.answer }, choice.label);
      }} />;
    case "application": {
      const record = records.applications[card.id];
      if (!record) return <Gone label="Application" />;
      return <Decision kind="application" id={card.id} view={applicationCard(record)} name={applicationTitle(record)} full={full} waitingTurn={waitingTurn} actions={actions} />;
    }
    case "campaign": {
      const record = records.campaigns[card.id];
      if (!record) return <Gone label="Campaign" />;
      return <Decision kind="campaign" id={card.id} view={campaignCard(record)} name={record.name} full={full} waitingTurn={waitingTurn} actions={actions} />;
    }
    case "research": {
      const record = records.research[card.id];
      return record ? <Company record={record} full={full} open={actions.open} /> : <Gone label="Company" />;
    }
    case "attention": return <ResultList label="Waiting for you">{card.items.map((item) => {
      const current = item.kind === "application" ? records.applications[item.id] : records.campaigns[item.id];
      const view = item.kind === "application" ? records.applications[item.id] && applicationCard(records.applications[item.id]!) : records.campaigns[item.id] && campaignCard(records.campaigns[item.id]!);
      // The list was right when it was asked for. The state beside each one is from now.
      return <ResultItem key={item.id} title={item.title} meta={view ? view.status : "Removed since then"}
        action={current && <Button aria-label={`Open ${item.title}`} onClick={() => actions.open({ kind: item.kind, id: item.id })}>Open</Button>} />;
    })}</ResultList>;
    case "activity": return <ResultList label="What happened">{card.items.map((item) => <ResultItem key={item.id}
      title={item.href ? <Link data-slot="result-link" href={item.href} prefetch={false} className="underline-offset-4 hover:underline">{item.text}</Link> : item.text}
      meta={<LocalTime value={item.at} />} status={item.left ? <StatusTag tone="success">Left Karera</StatusTag> : undefined} />)}</ResultList>;
  }
}

const Gone = ({ label }: { label: string }) => <ResultList label={label}><ResultItem title={`${label} removed`} meta="It was deleted since this message." /></ResultList>;

function Jobs({ card, busy, press }: { card: Extract<Card, { type: "jobs" }>; busy: boolean; press: CardActions["press"] }) {
  const more = card.total - card.jobs.length;
  return <div data-slot="jobs" className="grid justify-items-start gap-2 *:w-full">
    <ResultList label="Jobs">{card.jobs.map((job) => <Job key={job.id} job={job} busy={busy} press={press} />)}</ResultList>
    {more > 0 && <div data-slot="jobs-more"><LinkButton href={card.href} variant="quiet">See all {card.total.toLocaleString("en-GB")} jobs</LinkButton></div>}
  </div>;
}

function Job({ job, busy, press }: { job: ChatJob; busy: boolean; press: CardActions["press"] }) {
  const router = useRouter();
  const name = `${job.title} at ${job.company}`;
  const href = `/account/jobs/${job.id}`;
  const places = job.places ?? [];
  const apply = (id: string, place: string | null) => press({ type: "prepare_application", jobId: id }, `Prepare an application for ${place ? `${name}, ${place}` : name}`);
  return <ResultItem title={<Link data-slot="result-link" href={href} prefetch={false} className="underline-offset-4 hover:underline">{job.title}</Link>}
    meta={[job.company, job.location, job.facts].filter(Boolean).join(" · ")} reason={job.reason} status={job.closed ? <StatusTag tone="warning">Closed</StatusTag> : undefined}
    action={<div data-slot="job-actions" className="flex items-center">
      {!job.closed && (places.length > 1
        // Each place has its own form, so the person picks one.
        ? <DropdownMenu>
          <DropdownMenuTrigger asChild><Button aria-label={`Apply: ${name}, choose a place`} disabled={busy}>Apply</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Apply in</DropdownMenuLabel>
            {places.map((place) => <DropdownMenuItem key={place.id} onSelect={() => apply(place.id, place.location)}>{place.location}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        : <Button aria-label={`Apply: ${name}`} disabled={busy} onClick={() => apply(job.id, job.location)}>Apply</Button>)}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><BaseButton type="button" variant="ghost" size="icon" className="-mr-2" aria-label={`More for ${name}`}><EllipsisIcon aria-hidden="true" /></BaseButton></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => router.push(href)}><ExternalLinkIcon aria-hidden="true" />See the job</DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onSelect={() => press({ type: "research_company", jobId: job.id }, `Research the company behind ${name}`)}><Building2Icon aria-hidden="true" />Research the company</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>} />;
}

function Decision({ kind, id, view, name, full, waitingTurn, actions }: { kind: "application" | "campaign"; id: string; view: RecordCard; name: string; full: boolean; waitingTurn: string | null; actions: CardActions }) {
  const [declining, setDeclining] = useState(false);
  const open = () => actions.open({ kind, id });
  if (!full) return <ResultList label={name}><ResultItem title={name} meta={view.status} action={<Button aria-label={`Open ${name}`} onClick={open}>Open</Button>} /></ResultList>;
  return <ApprovalCard state={view.state} status={view.status} title={view.title} actions={<>
    <Button variant={view.waits ? "primary" : "secondary"} onClick={open}>{view.open}</Button>
    {waitingTurn && view.waits && <Button pending={declining} pendingLabel="Saving…" onClick={async () => { setDeclining(true); await actions.decline(waitingTurn); setDeclining(false); }}>Not now</Button>}
  </>}><p data-slot="record-line">{kind === "campaign" && `${name}. `}{view.text}</p></ApprovalCard>;
}

function Company({ record, full, open }: { record: ResearchRecord; full: boolean; open: CardActions["open"] }) {
  const facts = full && record.status === "ready" ? record.facts.slice(0, 3) : [];
  return <ResultList label={record.company}>
    <ResultItem title={record.company} meta={researchLine(record)} reason={record.drafts[0] ? `Email written to ${record.drafts[0].contact}: ${record.drafts[0].subject}` : undefined}
      action={<Button aria-label={`View ${record.company}`} onClick={() => open({ kind: "research", id: record.id })}>View</Button>} />
    {facts.length > 0 && <li data-slot="facts-row" className="border-t px-4 py-3.5"><ul data-slot="facts-list" aria-label={`Facts about ${record.company}`} className="grid gap-2 text-[0.9375rem]">
      {facts.map(({ text, url }) => <li key={text} data-slot="fact-line" className="wrap-anywhere">{text} <SourceLink href={url}>{new URL(url).hostname.replace(/^www\./, "")}</SourceLink></li>)}
    </ul></li>}
  </ResultList>;
}
