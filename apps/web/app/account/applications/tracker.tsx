"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button, Checkbox, EmptyState, LinkButton, Notice, RecordItem, RecordList, Section, StatusTag, TextField } from "@/app/ui";
import type { ApplicationSummary } from "@/server/applications/view";

import styles from "./applications.module.css";
import { call, messageOf } from "./rpc";
import { groupOf, groups, providerNames, statusTag } from "./status-text";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function StartForm({ link, canDraft }: { link: string; canDraft: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState(link);
  const [draft, setDraft] = useState(canDraft);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function start(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!url.trim()) { setError("Paste the link of a job first."); return; }
    setPending(true);
    setError("");
    try {
      const { id } = await call<{ id: string }>("start", { url: url.trim(), draftWithAi: draft });
      router.push(`/account/applications/${id}`);
    } catch (failure) {
      setError(messageOf(failure));
      setPending(false);
    }
  }

  return <form className={styles.start} onSubmit={(event) => void start(event)} noValidate>
    <TextField label="Job link" type="url" inputMode="url" autoComplete="off" value={url} error={error || undefined}
      hint="A job on Greenhouse or Lever, for example jobs.lever.co/company/…" onChange={(event) => { setUrl(event.target.value); setError(""); }} />
    {canDraft && <Checkbox label="Draft open questions with AI" checked={draft} onChange={(event) => setDraft(event.target.checked)}
      hint="Sends the form’s questions and your approved work facts to Karera’s AI provider. Your contact details and CV file are not sent to it." />}
    <Button type="submit" variant="primary" pending={pending} pendingLabel="Opening the job…">Prepare application</Button>
  </form>;
}

export function Tracker({ initial, link, canDraft }: { initial: ApplicationSummary[]; link: string; canDraft: boolean }) {
  const [items, setItems] = useState(initial);
  const [offline, setOffline] = useState(false);
  const working = items.some((item) => groupOf(item) === "working");

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => {
      call<ApplicationSummary[]>("list", {}, "query").then((next) => { setItems(next); setOffline(false); }, () => setOffline(true));
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [working]);

  return <>
    <Section id="start" title="Prepare a new application"><StartForm link={link} canDraft={canDraft} /></Section>
    {offline && <Notice tone="warning" live>Karera could not be reached. The list below may be out of date.</Notice>}
    {!items.length && <EmptyState title="No applications yet" action={<LinkButton href="/account/jobs">Find a job</LinkButton>}>
      Pick a job, and Karera prepares its form for you to check.
    </EmptyState>}
    {groups.map(({ id, title, description }) => {
      const rows = items.filter((item) => groupOf(item) === id);
      return rows.length > 0 && <Section key={id} id={"group-" + id} title={title} description={description}>
        <RecordList label={title}>{rows.map((item) => {
          const tag = statusTag(item);
          return <RecordItem key={item.id} title={item.title} href={`/account/applications/${item.id}`}
            meta={[item.company, item.location, providerNames[item.provider], item.submittedAt ? `Submitted ${day.format(new Date(item.submittedAt))}` : null].filter(Boolean).join(" · ")}
            status={<StatusTag tone={tag.tone}>{tag.text}</StatusTag>} />;
        })}</RecordList>
      </Section>;
    })}
  </>;
}
