"use client";

import { useEffect, useState, type FormEvent, type RefObject } from "react";

import { Button, LinkButton, Notice, Select, TextArea, TextField, useToast } from "@/app/ui";
import type { ContactView } from "@/server/research/contacts";
import type { ResearchView } from "@/server/research/research";

import { change, messageOf } from "../api";
import styles from "../outreach.module.css";
import { contactStatus, removedReason } from "../wording";
import { AboutYou } from "./about-you";
import { SourceLink } from "./evidence";
import { SaveToCampaign } from "./save-to-campaign";

type Draft = ResearchView["drafts"][number];
type Shared = { research: ResearchView; onChange: (next: ResearchView) => void };
type Edits = { /** The text differs from the saved one. */ onEdited?: (edited: boolean) => void };

export function DraftSection({ research, contact, onChange, onEdited, headingRef }: Shared & Edits & { contact: ContactView | null; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const draft = contact ? research.drafts.find((item) => item.contactId === contact.id) ?? null : null;
  useEffect(() => { if (!draft) onEdited?.(false); }, [draft, onEdited]);
  return <section className={styles.draft} aria-labelledby="draft">
    <h2 id="draft" ref={headingRef} tabIndex={-1}>{contact ? `Email to ${contact.name}` : "Your email"}</h2>
    {!research.canDraft ? <Notice tone="warning">Writing is not set up on this server yet. You can still use the contacts above and the facts below.</Notice>
      : !research.claims.length ? <p className={styles.quiet}>Karera needs at least one company fact with a source before it can write an email.</p>
        : !contact ? <p className={styles.quiet}>Choose who to write to above. Karera then writes a short email from the facts below.</p>
          : <>
            <AboutYou key={draft ? "written" : "new"} research={research} onChange={onChange} />
            {!draft && <WriteForm research={research} contact={contact} draft={null} onChange={onChange} />}
            {draft && <DraftEditor key={draft.revision} research={research} contact={contact} draft={draft} onChange={onChange} onEdited={onEdited} />}
          </>}
  </section>;
}

function WriteForm({ research, contact, draft, onChange }: Shared & { contact: ContactView; draft: Draft | null }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function write(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      onChange(await change<ResearchView>("createDraft", {
        researchId: research.id, contactId: contact.id,
        options: { language: form.get("language"), tone: form.get("tone"), length: form.get("length") },
      }));
    } catch (reason) {
      setError(messageOf(reason));
      setPending(false);
    }
  }

  return <form className={styles.options} onSubmit={write}>
    <Select label="Language" name="language" defaultValue={draft?.language ?? "en"} options={[{ value: "en", label: "English" }, { value: "tr", label: "Turkish" }]} />
    <Select label="Tone" name="tone" defaultValue={draft?.tone ?? "direct"}
      options={[{ value: "direct", label: "Direct" }, { value: "warm", label: "Warm" }, { value: "formal", label: "Formal" }]} />
    <Select label="Length" name="length" defaultValue={draft?.length ?? "short"} options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }]} />
    <Button type="submit" variant={draft ? "secondary" : "primary"} pending={pending} pendingLabel="Writing and checking…">{draft ? "Write a new version" : "Write email"}</Button>
    <p className={styles.quiet} role="status">{pending ? "Each sentence is checked against its source. This takes up to a minute."
      : draft ? "This replaces the text above." : "Nothing is sent. You can edit everything."}</p>
    {error && <Notice tone="danger" live className={styles.wide}>{error}</Notice>}
  </form>;
}

/** What became of an email after it left this page. */
const standings: Record<Exclude<Draft["standing"], "draft">, { tone: "success" | "info" | "warning" | "danger"; title: string; text: string }> = {
  in_campaign: { tone: "info", title: "This email is in a campaign draft", text: "Nothing has been sent. Read and approve it there." },
  planned: { tone: "info", title: "This email is approved", text: "It has not left yet. You can still pause or cancel it there." },
  sending: { tone: "info", title: "This email is leaving now", text: "It can no longer be stopped. The campaign shows the result in a moment." },
  sent: { tone: "success", title: "This email was sent", text: "The campaign shows when it left, and if someone replied." },
  unconfirmed: { tone: "warning", title: "This email may have been sent", text: "Google did not confirm it. Open the campaign and say what you found." },
  returned: { tone: "danger", title: "This email came back", text: "Their mail server did not take it. Karera will not write to this address again." },
  not_sent: { tone: "warning", title: "This email was not sent", text: "The campaign shows why." },
};

function DraftEditor({ research, contact, draft, onChange, onEdited }: Shared & Edits & { contact: ContactView; draft: Draft }) {
  const toast = useToast();
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const edited = subject !== draft.subject || body !== draft.body;
  // Nothing is reported on the way out: a closed panel keeps the text, so its changes are still not saved.
  useEffect(() => { onEdited?.(edited); }, [edited, onEdited]);
  const inCampaign = draft.campaignId !== null;
  const recipient = contactStatus(contact, research.canFindContacts);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!edited || pending) return;
    setPending(true);
    setError("");
    try {
      const next = await change<ResearchView>("updateDraft", { researchId: research.id, draftId: draft.id, revision: draft.revision, subject, body });
      const removed = next.drafts.find(({ id }) => id === draft.id)?.removed.length ?? 0;
      onChange(next);
      toast({ message: removed ? "Saved. Some sentences were removed." : "Saved. Every sentence passed the check." });
    } catch (reason) {
      setError(messageOf(reason));
      setPending(false);
    }
  }

  return <>
    {draft.standing !== "draft" && <Notice tone={standings[draft.standing].tone} title={standings[draft.standing].title} className={styles.gap}
      action={<LinkButton href={"/account/campaigns/" + draft.campaignId} variant="primary">Open campaign</LinkButton>}>
      {standings[draft.standing].text}
    </Notice>}
    {!inCampaign && draft.removed.length > 0 && <Notice tone="warning" className={styles.gap}
      title={draft.removed.length === 1 ? "1 sentence was removed" : `${draft.removed.length} sentences were removed`}>
      <p>{removedReason(draft.removed)}</p>
      <ul className={styles.removed}>{draft.removed.map((sentence, index) => <li key={index}>{sentence.text}</li>)}</ul>
    </Notice>}
    <div className={styles.review}>
      <div>
        <form className={styles.form} onSubmit={save}>
          <p className={styles.to}><span className={styles.quiet}>To</span> {contact.email}</p>
          <TextField label="Subject" value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={200} readOnly={inCampaign} required />
          <TextArea label="Email" value={body} onChange={(event) => setBody(event.target.value)} rows={13} maxLength={6_000} readOnly={inCampaign} required />
          {error && <Notice tone="danger" live>{error}</Notice>}
          {!inCampaign && <div className={styles.buttons}>
            {edited ? <>
              <Button type="submit" variant="primary" pending={pending} pendingLabel="Checking…">Check and save</Button>
              <Button variant="quiet" disabled={pending} onClick={() => { setSubject(draft.subject); setBody(draft.body); setError(""); }}>Undo changes</Button>
            </> : <Button variant="primary" onClick={() => setSaving(true)}>Add to a campaign</Button>}
          </div>}
          {!inCampaign && <p className={styles.quiet}>{edited ? "Your changes are checked against the sources again before they are saved."
            : contact.verification === "verified" ? "Nothing is sent until you approve the campaign." : recipient.note}</p>}
        </form>
        <details className={styles.more}><summary>{inCampaign ? "Write another version" : "Change language, tone or length"}</summary>
          <WriteForm research={research} contact={contact} draft={draft} onChange={onChange} />
        </details>
      </div>
      <DraftSources research={research} draft={draft} stale={edited} />
    </div>
    <SaveToCampaign open={saving} onClose={() => setSaving(false)} research={research} draft={draft} onChange={onChange} />
  </>;
}

function DraftSources({ research, draft, stale }: { research: ResearchView; draft: Draft; stale: boolean }) {
  const urls = new Map(research.claims.map((claim) => [claim.evidenceChunkId, claim.url]));
  const jobUrl = research.pages.find(({ kind }) => kind === "job")?.url;
  return <aside className={styles.sources} aria-labelledby="draft-sources">
    <h3 id="draft-sources">Where each statement comes from</h3>
    {stale && <p className={styles.quiet}>For the last saved text.</p>}
    <ol>{draft.sentences.map((sentence, index) => <li key={index}>
      <p>{sentence.text}</p>
      {sentence.sources.map((source, position) => {
        const url = source.kind === "company" ? urls.get(source.evidenceChunkId) ?? jobUrl : undefined;
        return <div key={position} className={styles.support}>
          <blockquote>{source.quote.length > 260 ? source.quote.slice(0, 260).trimEnd() + "…" : source.quote}</blockquote>
          {source.kind === "candidate" ? <span className={styles.quiet}>From your facts</span> : url && <SourceLink url={url} />}
        </div>;
      })}
    </li>)}</ol>
    <p className={styles.quiet}>Greetings, questions and wishes need no source.</p>
  </aside>;
}
