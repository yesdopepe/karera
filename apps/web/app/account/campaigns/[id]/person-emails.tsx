"use client";

import { useState, type FormEvent } from "react";

import { Actions, Button, ConfirmDialog, LinkButton, Notice, StatusTag, TextArea, TextField } from "@/app/ui";
import { draftEmailInput, optOutFor } from "@/server/campaigns/contract";

import { mutate, type Campaign, type Email, type Person } from "../api";
import { LocalTime } from "../local-time";
import { blockerText, emailNote, emailStatus, markClaims, safeLink } from "../words";
import styles from "./campaign.module.css";

type Act = (work: () => Promise<Campaign>) => Promise<string | null>;

/** Everything one person would get, exactly as it would arrive, with the sources beside it. */
export function PersonEmails({ campaign, person, editing, onEdit, act }: {
  campaign: Campaign; person: Person; editing: boolean; onEdit: (messageId: string | null) => void; act: Act;
}) {
  const headingId = `person-${person.contactId}`;
  return <article className={styles.person} aria-labelledby={headingId}>
    <header className={styles.personHead}>
      <div>
        <h3 id={headingId}>{person.name}</h3>
        <p className={styles.note}>{[person.title, person.company].filter(Boolean).join(", ")}</p>
        <p className={styles.address}>{person.email}</p>
        <AddressCheck person={person} />
      </div>
      <PersonActions campaign={campaign} person={person} editing={editing} onEdit={onEdit} act={act} />
    </header>
    {person.blocker && <Notice tone="warning" title="Karera cannot email this person">{blockerText[person.blocker]}</Notice>}
    {editing && person.draft
      ? <EditEmail campaign={campaign} person={person} draft={person.draft} onDone={() => onEdit(null)} act={act} />
      : <div className={styles.columns}>
        <ol className={styles.emails} aria-label={`Emails to ${person.name}`}>
          {person.emails.map((email) => <EmailPreview key={email.sequence} campaign={campaign} person={person} email={email} act={act} />)}
        </ol>
        <Sources person={person} />
      </div>}
  </article>;
}

function AddressCheck({ person }: { person: Person }) {
  const source = safeLink(person.foundAt);
  return <p className={styles.note}>
    {person.check?.provider === "test_address" ? "The owner of this server listed this address for tests"
      : person.check?.status === "verified" ? <>Address confirmed as working on <LocalTime value={person.check.checkedAt} show="day" /></> : "Address not confirmed as working"}
    {source && <> · <a href={source} target="_blank" rel="noopener noreferrer">Where it was found<span className={styles.hidden}> (opens in a new tab)</span></a></>}
  </p>;
}

function PersonActions({ campaign, person, editing, onEdit, act }: { campaign: Campaign; person: Person; editing: boolean; onEdit: (messageId: string | null) => void; act: Act }) {
  const [asking, setAsking] = useState<"remove" | "block" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setPending(true);
    const problem = await act(() => asking === "remove"
      ? mutate("campaign.removeEmail", { campaignId: campaign.id, messageId: person.messageId })
      : mutate("campaign.blockRecipient", { campaignId: campaign.id, contactId: person.contactId }));
    setPending(false);
    setError(problem ?? "");
    if (!problem) setAsking(null);
  }

  return <>
    {campaign.editable
      ? !editing && <Actions>
        <Button onClick={() => onEdit(person.messageId)} aria-label={`Edit email to ${person.name}`}>Edit email</Button>
        {campaign.people.length > 1 && <Button variant="quiet" aria-label={`Remove ${person.name}`} onClick={() => { setError(""); setAsking("remove"); }}>Remove</Button>}
      </Actions>
      : person.suppressed ? <StatusTag>Do not contact</StatusTag>
        : <Button variant="quiet" aria-label={`Do not contact again: ${person.name}`} onClick={() => { setError(""); setAsking("block"); }}>Do not contact again</Button>}
    <ConfirmDialog open={asking !== null} pending={pending} error={error || undefined} onCancel={() => setAsking(null)} onConfirm={() => void confirm()} tone="danger" pendingLabel="Saving…"
      title={asking === "remove" ? `Remove ${person.name}?` : `Stop contacting ${person.name}?`}
      confirmLabel={asking === "remove" ? "Remove this email" : "Do not contact again"}
      description={asking === "remove"
        ? "The draft for this person is deleted. Nothing was sent to them from this campaign."
        : `Karera cancels every waiting email to ${person.email} and will not write to that address again, in any campaign. Use this if they asked you to stop.`} />
  </>;
}

function EmailPreview({ campaign, person, email, act }: { campaign: Campaign; person: Person; email: Email; act: Act }) {
  const status = emailStatus(email);
  const note = emailNote(email);
  const parts = markClaims(email.body, email.sequence === 0 ? person.evidence.map(({ claim }) => claim) : []);
  return <li className={styles.email}>
    <div className={styles.emailTop}>
      <h4>{email.sequence === 0 ? "First email" : `Follow-up ${email.sequence}`}</h4>
      {!campaign.editable && <StatusTag tone={status.tone}>{status.label}</StatusTag>}
      <EmailTime email={email} editable={campaign.editable} waitsForStart={Boolean(campaign.startAt)} />
    </div>
    {note && <p className={styles.note}>{note}</p>}
    {email.status === "outcome_unknown" && !email.repliedAt && <Unconfirmed campaign={campaign} person={person} email={email} act={act} />}
    <p className={styles.subject}><span>Subject</span> {email.subject}</p>
    <p className={styles.body}>{parts.map(({ text, claim }, index) => claim === null
      ? <span key={index}>{text}</span>
      : <mark key={index}>{text}<sup>{claim + 1}</sup><span className={styles.hidden}> (see source {claim + 1})</span></mark>)}</p>
  </li>;
}

function EmailTime({ email, editable, waitsForStart }: { email: Email; editable: boolean; waitsForStart: boolean }) {
  if (email.repliedAt) return <span className={styles.note}>Replied <LocalTime value={email.repliedAt} /></span>;
  if (email.sentAt) return <span className={styles.note}>Sent <LocalTime value={email.sentAt} /></span>;
  if (editable && email.sequence > 0) {
    return <span className={styles.note}>{email.delayDays} {email.delayDays === 1 ? "day" : "days"} after the email before it{email.plannedAt && <>, about <LocalTime value={email.plannedAt} show="day" /></>}</span>;
  }
  if (editable && !waitsForStart && email.plannedAt) return <span className={styles.note}>About <LocalTime value={email.plannedAt} /> if you approve now</span>;
  if (email.plannedAt) return <span className={styles.note}>{email.estimated ? "About" : "Planned for"} <LocalTime value={email.plannedAt} /></span>;
  return null;
}

/** The one case where Karera cannot know. It never sends again, so the person looks once. */
function Unconfirmed({ campaign, person, email, act }: { campaign: Campaign; person: Person; email: Email; act: Act }) {
  const [pending, setPending] = useState<"sent" | "not_sent" | null>(null);
  const [error, setError] = useState("");
  async function answer(sent: boolean) {
    if (!email.id || pending) return;
    setPending(sent ? "sent" : "not_sent");
    setError(await act(() => mutate("campaign.resolveUnknown", { campaignId: campaign.id, messageId: email.id ?? "", sent })) ?? "");
    setPending(null);
  }
  const sentFolder = "https://mail.google.com/mail/" + (campaign.sender ? `?authuser=${encodeURIComponent(campaign.sender)}` : "") + "#sent";
  return <Notice tone="warning" title="This email may have been sent" action={<>
    <LinkButton href={sentFolder} external>Open Sent in Gmail</LinkButton>
    <Button pending={pending === "sent"} pendingLabel="Saving…" onClick={() => void answer(true)}>It was sent</Button>
    <Button pending={pending === "not_sent"} pendingLabel="Saving…" onClick={() => void answer(false)}>It was not sent</Button>
  </>}>
    <p>Google did not confirm it, so Karera will not send it again. For 24 hours Karera also looks for it in your Sent folder.</p>
    <p>You can look for the email to {person.email} yourself and say what you found. Either answer cancels the follow-ups to this person, and neither sends anything.</p>
    {error && <p role="alert">{error}</p>}
  </Notice>;
}

function Sources({ person }: { person: Person }) {
  return <aside className={styles.sources} aria-label={`Sources for the email to ${person.name}`}>
    <h4>Where the facts come from</h4>
    {person.evidence.length === 0 ? <p className={styles.note}>No sources are saved for this email. Check every fact in it yourself.</p> : <ol>
      {person.evidence.map((item, index) => {
        const link = safeLink(item.sourceUrl ?? item.portfolioUrl);
        const title = item.sourceTitle ?? item.portfolioTitle ?? "Source";
        return <li key={index}>
          <p>{item.claim}</p>
          <Quote text={item.quote ?? item.portfolioText} />
          <p className={styles.note}>
            {item.portfolioTitle && !item.sourceTitle && "From your profile: "}
            {link ? <a href={link} target="_blank" rel="noopener noreferrer">{title}<span className={styles.hidden}> (opens in a new tab)</span></a> : title}
            {item.fetchedAt && <>, read <LocalTime value={item.fetchedAt} show="day" /></>}
          </p>
        </li>;
      })}
    </ol>}
  </aside>;
}

/** A long passage would push the approval far down the page, so it opens on request. */
function Quote({ text }: { text: string | null }) {
  if (!text) return null;
  if (text.length <= 280) return <blockquote>{text}</blockquote>;
  return <>
    <blockquote>{text.slice(0, text.lastIndexOf(" ", 220))}…</blockquote>
    <details><summary>Show the whole passage</summary><blockquote>{text}</blockquote></details>
  </>;
}

function EditEmail({ campaign, person, draft, onDone, act }: { campaign: Campaign; person: Person; draft: { subject: string; body: string }; onDone: () => void; act: Act }) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const parsed = draftEmailInput.safeParse({ campaignId: campaign.id, messageId: person.messageId, subject, body });
    setErrors(parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    if (!parsed.success) return;
    setPending(true);
    const problem = await act(() => mutate("campaign.updateEmail", parsed.data));
    setPending(false);
    setFailure(problem ?? "");
    if (!problem) onDone();
  }

  return <form className={styles.editor} onSubmit={(event) => void save(event)} noValidate aria-label={`Email to ${person.name}`}>
    <TextField label="Subject" autoFocus value={subject} error={errors.subject} onChange={(event) => setSubject(event.currentTarget.value)} />
    <TextArea label="Email" rows={12} value={body} error={errors.body} onChange={(event) => setBody(event.currentTarget.value)}
      hint={person.evidence.length ? "If you change a sentence that has a source, Karera removes the source, because it no longer supports the exact words." : undefined} />
    <p className={styles.note}>Karera adds this line at the end of every email: “{optOutFor(body)}”</p>
    {failure && <Notice tone="danger" live>{failure}</Notice>}
    <Actions>
      <Button type="submit" variant="primary" pending={pending} pendingLabel="Saving…">Save email</Button>
      <Button disabled={pending} onClick={onDone}>Discard changes</Button>
    </Actions>
  </form>;
}
