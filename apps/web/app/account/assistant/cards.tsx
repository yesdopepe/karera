"use client";

import { Building2Icon, EllipsisIcon, ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, LinkButton, StatusTag } from "@/app/ui";
import { ApprovalCard, EmailPreview, QuestionChoices, ResultBlock, ResultItem, ResultList, ResultMore, SourceLink } from "@/app/ui/chat";
import { Button as BaseButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { languageIn } from "@/server/campaigns/contract";
import type { ChatAction } from "@/server/chat/contract";
import type { Card, ChatJob, ChatRecords, ResearchPerson, ResearchRecord } from "@/server/chat/view";

import { LocalTime } from "../campaigns/local-time";
import { contactStatus, emailLine, shortUrl } from "../outreach/wording";
import { applicationCard, applicationTitle, campaignCard, draftLine, researchLine, type RecordCard } from "./words";

export type OpenRecord = { kind: "application" | "campaign" | "research"; id: string; /** Goes straight to the email to this contact. */ writeTo?: string };
export type CardActions = {
  open: (record: OpenRecord) => void;
  press: (action: ChatAction, words: string) => void;
  decline: (turnId: string) => Promise<void>;
  /** Sends words as the person's own message. */
  again: (message: string) => void;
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
  /** Nothing was said after this card. */
  last: boolean;
  /** What the person wrote before this answer. */
  asked: string;
  actions: CardActions;
};

export function CardView({ card, stepId, records, full, waitingTurn, busy, last, asked, actions }: CardProps) {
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
      return <Decision kind="application" id={card.id} view={applicationCard(record)} name={applicationTitle(record)} full={full} last={last} waitingTurn={waitingTurn} actions={actions} />;
    }
    case "campaign": {
      const record = records.campaigns[card.id];
      if (!record) return <Gone label="Campaign" />;
      return <Decision kind="campaign" id={card.id} view={campaignCard(record)} name={record.name} full={full} last={last} waitingTurn={waitingTurn} actions={actions} />;
    }
    case "research": {
      const record = records.research[card.id];
      return record ? <Company record={record} full={full} last={last} busy={busy} actions={actions} /> : <Gone label="Company" />;
    }
    // Once the person has gone on, the question is over.
    case "site": return last && <QuestionChoices question={`Is ${card.host} the right website?`} lead="Karera has not opened it yet. If it is wrong, type the right one below." choices={[{ id: "yes", label: `Yes, read ${card.host}` }]} disabled={busy}
      onChoose={() => actions.again(languageIn(asked) === "tr" ? `Evet, ${card.host} sitesini oku` : `Yes, read ${card.host}`)} />;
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

function Decision({ kind, id, view, name, full, last, waitingTurn, actions }: { kind: "application" | "campaign"; id: string; view: RecordCard; name: string; full: boolean; last: boolean; waitingTurn: string | null; actions: CardActions }) {
  const [declining, setDeclining] = useState(false);
  const open = () => actions.open({ kind, id });
  if (!full) return <ResultList label={name}><ResultItem title={name} meta={view.status} action={<Button aria-label={`Open ${name}`} onClick={open}>Open</Button>} /></ResultList>;
  return <ApprovalCard state={view.state} status={view.status} title={view.title} actions={<>
    <Button variant={view.waits && last ? "primary" : "secondary"} onClick={open}>{view.open}</Button>
    {waitingTurn && view.waits && <Button pending={declining} pendingLabel="Saving…" onClick={async () => { setDeclining(true); await actions.decline(waitingTurn); setDeclining(false); }}>Not now</Button>}
  </>}><p data-slot="record-line">{kind === "campaign" && `${name}. `}{view.text}</p></ApprovalCard>;
}

/** A company from the first fact to the written email. Every next step has a button here. */
function Company({ record, full, last, busy, actions }: { record: ResearchRecord; full: boolean; last: boolean; busy: boolean; actions: CardActions }) {
  const [others, setOthers] = useState(false);
  const [picked, setPicked] = useState("");
  const { company, people } = record;
  const draft = record.drafts.find(({ id }) => id === picked) ?? record.drafts[0];
  const openCompany = () => actions.open({ kind: "research", id: record.id });
  const top = <ResultItem title={company} meta={researchLine(record)} reason={!full && draft && draftLine(draft.contact.name, draft.standing)} action={<Button aria-label={`View company ${company}`} onClick={openCompany}>View company</Button>} />;
  if (!full || record.status !== "ready") return <ResultList label={company}>{top}</ResultList>;
  const rest = people.filter(({ id }) => id !== draft?.contact.id);
  const shown = !draft || others ? rest : [];
  const hidden = record.contacts - shown.length - (draft ? 1 : 0);
  return <ResultList label={company}>
    {top}
    {!draft && record.facts.length > 0 && <ResultBlock><ul data-slot="facts-list" aria-label={`Facts about ${company}`} className="grid gap-2 text-[0.9375rem]">
      {record.facts.slice(0, 3).map(({ text, url }) => <li key={text} data-slot="fact-line" className="wrap-anywhere">{text} <SourceLink href={url}>{hostOf(url)}</SourceLink></li>)}
    </ul></ResultBlock>}
    {draft && <ResultBlock><Draft key={draft.id} record={record} draft={draft} last={last} busy={busy} actions={actions} /></ResultBlock>}
    {shown.map((person) => <Person key={person.id} person={person} record={record} busy={busy} actions={actions} onPick={(id) => { setPicked(id); setOthers(false); }} />)}
    {record.contacts > 0 ? (shown.length === 0 && rest.length > 0 || hidden > 0 || record.canFindContacts) && <ResultMore>
      {shown.length === 0 && rest.length > 0 ? <Button variant="quiet" onClick={() => setOthers(true)}>Write to someone else</Button> : <>
        {hidden > 0 && <Button variant="quiet" onClick={openCompany}>See all {record.contacts} people</Button>}
        {record.canFindContacts && <Button variant="quiet" disabled={busy} onClick={() => actions.press({ type: "find_contacts", researchId: record.id }, `Find people at ${company}`)}>Find more people</Button>}
      </>}
    </ResultMore> : <ResultBlock><div data-slot="no-people" className="flex flex-wrap items-center justify-between gap-3">
      <p data-slot="no-people-text" className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">{record.canFindContacts ? "Next: find someone to write to, or type a name and a work email below." : "To write to them, type a name and a work email below."}</p>
      {record.canFindContacts && <Button variant={last ? "primary" : "secondary"} disabled={busy} onClick={() => actions.press({ type: "find_contacts", researchId: record.id }, `Find people at ${company}`)}>Find people</Button>}
    </div></ResultBlock>}
  </ResultList>;
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const needsCheck = (person: ResearchPerson, record: ResearchRecord) => person.verification === "unverified" && record.canFindContacts;

function CheckAddress({ person, record, busy, press, primary = false }: { person: ResearchPerson; record: ResearchRecord; busy: boolean; press: CardActions["press"]; primary?: boolean }) {
  return <Button variant={primary ? "primary" : "secondary"} disabled={busy} aria-label={`Check address of ${person.name}`}
    onClick={() => press({ type: "check_contact", researchId: record.id, contactId: person.id }, `Check the address of ${person.name}`)}>Check address</Button>;
}

function Person({ person, record, busy, actions, onPick }: { person: ResearchPerson; record: ResearchRecord; busy: boolean; actions: CardActions; onPick: (draftId: string) => void }) {
  const status = contactStatus(person, record.canFindContacts);
  const own = record.drafts.find(({ contact, campaignId }) => contact.id === person.id && !campaignId);
  const { written } = person;
  // Someone who has an email gets that one, not a second one by accident.
  const action = own ? <Button aria-label={`Open email to ${person.name}`} onClick={() => onPick(own.id)}>Open email</Button>
    : written && written.standing !== "not_sent" ? <Button aria-label={`Open campaign with ${person.name}`} onClick={() => actions.open({ kind: "campaign", id: written.campaignId })}>Open campaign</Button>
      : needsCheck(person, record) ? <CheckAddress person={person} record={record} busy={busy} press={actions.press} />
        : person.verification === "verified" && <Button disabled={busy} aria-label={`Write email to ${person.name}`}
          onClick={() => actions.press({ type: "draft_email", researchId: record.id, contactId: person.id }, `Write to ${person.name} at ${record.company}`)}>Write email</Button>;
  return <ResultItem title={person.name} meta={[person.title, person.email].filter(Boolean).join(" · ")} status={<StatusTag tone={status.tone}>{status.label}</StatusTag>}
    reason={own ? draftLine(person.name, "draft") : written && draftLine(person.name, written.standing)} action={action} />;
}

function Draft({ record, draft, last, busy, actions }: { record: ResearchRecord; draft: ResearchRecord["drafts"][number]; last: boolean; busy: boolean; actions: CardActions }) {
  const { contact, campaignId, sources, removed } = draft;
  const status = contactStatus(contact, record.canFindContacts);
  const usable = contact.verification === "verified" && !contact.blocked;
  // The campaign holds the text that counts now, and it can differ from this one.
  if (campaignId) return <div data-slot="email-moved" className="grid justify-items-start gap-3">
    <p data-slot="email-standing" className="text-[0.9375rem]">{draftLine(contact.name, draft.standing)}</p>
    <Button onClick={() => actions.open({ kind: "campaign", id: campaignId })}>Open campaign</Button>
  </div>;
  return <EmailPreview to={`${contact.name}, ${contact.email}`} subject={draft.subject} body={draft.body} added={draft.optOut} note={<>
    {(sources.length > 0 || removed > 0) && <p data-slot="email-sources">
      {sources.length > 0 && <>Facts about the company from {sources.slice(0, 3).map((url) => <span key={url} data-slot="email-source"><SourceLink href={url}>{shortUrl(url)}</SourceLink> </span>)}</>}
      {removed > 0 && (removed === 1 ? "1 sentence without a source was left out." : `${removed} sentences without a source were left out.`)}
    </p>}
    {contact.written && contact.written.standing !== "not_sent" && <p data-slot="email-earlier">{emailLine(contact.written.standing)} This is another one.</p>}
    <p data-slot="email-state">{usable ? "This email has not been sent. You check it once more before it leaves." : `This email has not been sent. ${status.note}`}</p>
  </>} actions={<>
    {usable ? <Button variant={last ? "primary" : "secondary"} disabled={busy} onClick={() => actions.press({ type: "review_email", researchId: record.id, draftId: draft.id }, `Review the email to ${contact.name}`)}>Review and send</Button>
      : needsCheck(contact, record) && <CheckAddress person={contact} record={record} busy={busy} press={actions.press} primary={last} />}
    <Button aria-label={`Edit email to ${contact.name}`} onClick={() => actions.open({ kind: "research", id: record.id, writeTo: contact.id })}>Edit</Button>
  </>} />;
}
