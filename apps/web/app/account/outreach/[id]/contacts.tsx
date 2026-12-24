"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button, Dialog, EmptyState, Notice, RecordItem, RecordList, Section, StatusTag, TextField, useToast } from "@/app/ui";
import type { ContactView } from "@/server/research/contacts";
import type { ResearchView } from "@/server/research/research";

import { change, messageOf } from "../api";
import styles from "../outreach.module.css";
import { contactStatus, emailLine } from "../wording";
import { SourceLink } from "./evidence";

const shownFirst = 5;
type Shared = { research: ResearchView; onChange: (next: ResearchView) => void };

export function Contacts({ research, selected, onChange, onWrite }: Shared & { selected: string | null; onWrite: (contactId: string) => void }) {
  const toast = useToast();
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "danger" | "info"; text: string } | null>(null);
  const { contacts } = research;

  async function find() {
    setBusy("find");
    setNotice(null);
    try {
      const result = await change<{ found: number; research: ResearchView }>("findContacts", { researchId: research.id });
      onChange(result.research);
      setNotice({ tone: "info", text: result.found
        ? `Hunter knows ${result.found} ${result.found === 1 ? "person" : "people"} at this company. Check an address before you use it.`
        : "Hunter knows no work address at this company with a public source." });
    } catch (error) {
      setNotice({ tone: "danger", text: messageOf(error) });
    } finally { setBusy(""); }
  }

  async function check(contact: ContactView) {
    setBusy(contact.id);
    setNotice(null);
    try {
      const { result, research: next } = await change<{ result: ContactView["verification"] | "removed"; research: ResearchView }>(
        "verifyContact", { researchId: research.id, contactId: contact.id });
      onChange(next);
      if (result === "removed") setNotice({ tone: "info", text: "This person asked Hunter not to share their address, so Karera deleted it." });
      else toast({ message: contact.email + ": " + contactStatus({ blocked: false, verification: result, verifiedBy: "hunter" }).label });
    } catch (error) {
      setNotice({ tone: "danger", text: messageOf(error) });
    } finally { setBusy(""); }
  }

  return <Section id="contacts" title="Who to write to" description={contacts.length ? "Best match for the role first. Addresses are deleted after 90 days." : undefined}
    actions={<>
      {research.canFindContacts && <Button pending={busy === "find"} pendingLabel="Searching…" onClick={find}>Find people</Button>}
      <Button variant="quiet" onClick={() => setAdding(true)}>Add an address</Button>
    </>}>
    {notice && <Notice tone={notice.tone} live className={styles.gap}>{notice.text}</Notice>}
    {!contacts.length ? <EmptyState headingLevel={3} title="No address on the pages Karera read">
      {research.canFindContacts ? "Use Find people to search for work addresses, or add one you already have." : "Add a work address you already have."}
    </EmptyState> : <RecordList label="Contacts">
      {(all ? contacts : contacts.slice(0, shownFirst)).map((contact) => {
        const status = contactStatus(contact, research.canFindContacts);
        const usable = !contact.blocked && contact.verification !== "invalid";
        const draft = research.drafts.find((item) => item.contactId === contact.id);
        const email = research.emails.find((item) => item.contactId === contact.id);
        return <RecordItem key={contact.id} title={contact.name} current={contact.id === selected}
          status={<StatusTag tone={status.tone}>{status.label}</StatusTag>}
          meta={[contact.title, contact.email].filter(Boolean).join(" · ")}
          actions={usable && <>
            <Button variant={contact.id === selected ? "quiet" : "secondary"} aria-label={`${draft ? "Open draft" : "Write"} to ${contact.name}`} onClick={() => onWrite(contact.id)}>
              {draft ? "Open draft" : "Write"}
            </Button>
            {contact.verification === "unverified" && research.canFindContacts &&
              <Button variant="quiet" pending={busy === contact.id} pendingLabel="Checking…" aria-label={`Check address of ${contact.name}`} onClick={() => check(contact)}>Check address</Button>}
          </>}>
          <p>{contact.reason}</p>
          {email && <p>{emailLine(email.standing)} <Link href={"/account/campaigns/" + email.campaignId}>Open campaign</Link></p>}
          <p className={styles.quiet}>{status.note} {contact.sourceUrl ? <SourceLink url={contact.sourceUrl} /> : contact.source === "user" ? "Added by you." : null}
            {contact.source === "hunter" && contact.confidence !== null && ` Hunter is ${Math.round(contact.confidence * 100)}% sure.`}</p>
        </RecordItem>;
      })}
    </RecordList>}
    {contacts.length > shownFirst && <Button variant="quiet" className={styles.outdent} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${contacts.length} contacts`}</Button>}
    <AddContact open={adding} onClose={() => setAdding(false)} research={research} onChange={onChange} />
  </Section>;
}

function AddContact({ open, onClose, research, onChange }: Shared & { open: boolean; onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    setPending(true);
    setError("");
    try {
      onChange(await change<ResearchView>("addContact", {
        researchId: research.id, email: value("email"), name: value("name"), ...(value("title") ? { title: value("title") } : {}),
      }));
      onClose();
    } catch (reason) {
      setError(messageOf(reason));
    } finally { setPending(false); }
  }

  return <Dialog open={open} onClose={() => { setError(""); onClose(); }} busy={pending} title="Add an address"
    description="Use a work address you have a good reason to write to. It stays marked as not checked until you check it.">
    <form className={styles.form} onSubmit={save} noValidate>
      <TextField label="Name" name="name" maxLength={120} autoComplete="off" required />
      <TextField label="Work email" name="email" type="email" inputMode="email" maxLength={254} autoComplete="off" spellCheck={false} required />
      <TextField label="Job title" name="title" optional maxLength={120} autoComplete="off" />
      {error && <Notice tone="danger" live>{error}</Notice>}
      <div><Button type="submit" variant="primary" pending={pending} pendingLabel="Adding…">Add address</Button></div>
    </form>
  </Dialog>;
}
