"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ConfirmDialog, Notice, PageHeader, Section, StatusTag } from "@/app/ui";

import { messageOf, mutate, query, type Campaign, type Gmail } from "../api";
import { GmailConnection } from "../gmail-connection";
import { LocalTime } from "../local-time";
import { campaignReason, campaignStatus, plural } from "../words";
import { Approval } from "./approval";
import styles from "./campaign.module.css";
import { PersonEmails } from "./person-emails";
import { SettingsForm, settingsKey } from "./settings-form";

const refreshMs = 5_000;
/** With more people than this, each can be folded. A draft starts open, because one approval covers all of it. */
const openPeople = 3;

export function CampaignDetail({ initial, gmail, returnTo, returnedError }: { initial: Campaign; gmail: Gmail; /** Where Google brings the person back, when this is not the campaign's own page. */ returnTo?: string; returnedError?: string }) {
  const [campaign, setCampaign] = useState(initial);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const change = useRef(0);
  const summary = useRef<HTMLDivElement>(null);
  const { id } = campaign;
  // An unconfirmed email can still turn up in Sent, and a sent one can get a reply.
  const live = !campaign.editable && campaign.people.some(({ emails }) => campaign.status === "active" || emails.some(({ status }) => status === "sending" || status === "outcome_unknown" || status === "sent"));

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const started = change.current;
    try {
      const next = await query("campaign.get", { campaignId: id }, signal);
      // A slow answer must not undo something the person did in the meantime.
      if (started === change.current) setCampaign(next);
      setStale(false);
    } catch {
      if (!signal?.aborted) setStale(true);
    }
  }, [id]);

  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(controller.signal); }, refreshMs);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [live, refresh]);

  /** Runs one change and shows the campaign as it is afterwards. Returns what went wrong, if anything. */
  const act = useCallback(async (work: () => Promise<Campaign>): Promise<string | null> => {
    change.current += 1;
    try {
      const next = await work();
      change.current += 1;
      setCampaign(next);
      return null;
    } catch (error) {
      void refresh();
      return messageOf(error);
    }
  }, [refresh]);

  // Google can end the permission while this page is open, so ask again instead of trusting the first answer.
  const mailboxNeeded = campaign.editable ? !campaign.sender || Boolean(returnedError) : campaign.status === "paused" && Boolean(campaign.stopReason?.startsWith("gmail_"));
  const own = `/account/campaigns/${id}`;
  const mailbox = mailboxNeeded && <Section id="gmail" title="Sending account">
    <GmailConnection initial={gmail} recheck={campaign.stopReason ?? "draft"} returnTo={returnTo ?? own} errorReturnTo={own} returnedError={returnedError} onChange={() => void refresh()} />
  </Section>;
  // Someone who opens a draft comes to read the emails. A mailbox problem leads only when it is why they are here.
  const mailboxFirst = !campaign.editable || Boolean(returnedError);
  const showSummary = useCallback(() => summary.current?.focus(), []);
  const status = campaignStatus(campaign.status);
  return <>
    <PageHeader back={{ href: "/account/campaigns", label: "All campaigns" }} title={campaign.name} status={<StatusTag tone={status.tone}>{status.label}</StatusTag>}
      actions={<Controls campaign={campaign} act={act} />} />
    <div ref={summary} tabIndex={-1} className={styles.summary} role="status">
      <Summary campaign={campaign} />
      {stale && <Notice tone="warning">Karera could not be reached, so this page may be out of date. It tries again every few seconds.</Notice>}
    </div>
    {mailboxFirst && mailbox}
    <Section id="emails" title={campaign.editable ? "What each person will get" : "Emails"} description={campaign.editable ? "This is the exact text. Marked sentences have a source." : undefined}>
      {campaign.people.length <= openPeople
        ? campaign.people.map((person) => <PersonEmails key={person.contactId} campaign={campaign} person={person} editing={editing === person.messageId} onEdit={setEditing} act={act} />)
        : campaign.people.map((person, index) => <details key={person.contactId} className={styles.fold} open={campaign.editable || index === 0}>
          <summary><strong>{person.name}</strong> <span className={styles.note}>{person.email}{person.blocker ? " · needs your attention" : ""}</span></summary>
          <PersonEmails campaign={campaign} person={person} editing={editing === person.messageId} onEdit={setEditing} act={act} />
        </details>)}
    </Section>
    {!mailboxFirst && mailbox}
    {campaign.editable && <Section id="settings" title="Schedule and follow-ups">
      <SettingsForm key={settingsKey(campaign)} campaign={campaign} onDirtyChange={setSettingsDirty} onSaved={(next) => { change.current += 1; setCampaign(next); }} />
    </Section>}
    {campaign.editable && <Approval campaign={campaign} unsaved={settingsDirty || editing !== null} act={act} onApproved={showSummary} />}
  </>;
}

function Summary({ campaign }: { campaign: Campaign }) {
  if (campaign.editable) return <p>Nothing has been sent. Read the emails, choose when they leave, then approve at the end of this page.</p>;
  const emails = campaign.people.flatMap((person) => person.emails);
  const count = (status: string) => emails.filter((email) => email.status === status).length;
  const replies = campaign.people.filter((person) => person.emails.some(({ repliedAt }) => repliedAt)).length;
  const next = emails.flatMap(({ status, plannedAt }) => status === "queued" && plannedAt ? [plannedAt] : []).sort()[0];
  const reason = campaign.status === "active" || campaign.status === "completed" ? null : campaignReason(campaign);
  const waiting = count("queued");
  const unsure = count("outcome_unknown");
  return <>
    <p>
      <strong>{plural(count("sent"), "email")} sent</strong> from {campaign.sender}
      {unsure > 0 && <>, {unsure} not confirmed</>}{waiting > 0 && <>, {waiting} waiting</>}{replies > 0 && <>, {plural(replies, "person", "people")} replied</>}.
      {campaign.status === "active" && next && <> Next one about <LocalTime value={next} />.</>}
      {campaign.approvedAt && <> You approved it on <LocalTime value={campaign.approvedAt} />.</>}
    </p>
    {reason && <Notice tone={campaign.status === "failed" ? "danger" : campaign.status === "paused" ? "warning" : "neutral"}>{reason}</Notice>}
  </>;
}

function Controls({ campaign, act }: { campaign: Campaign; act: (work: () => Promise<Campaign>) => Promise<string | null> }) {
  const router = useRouter();
  const [pending, setPending] = useState<"pause" | "resume" | "cancel" | null>(null);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);

  async function run(action: "pause" | "resume" | "cancel") {
    setPending(action);
    const problem = await act(() => mutate(`campaign.${action}`, { campaignId: campaign.id }));
    setPending(null);
    setError(problem ?? "");
    if (!problem) setAsking(false);
  }

  async function deleteDraft() {
    setPending("cancel");
    try {
      await mutate("campaign.deleteDraft", { campaignId: campaign.id });
      router.replace("/account/campaigns");
    } catch (problem) {
      setError(messageOf(problem));
      setPending(null);
    }
  }

  if (!campaign.editable && campaign.status !== "active" && campaign.status !== "paused") return null;
  const waiting = campaign.people.flatMap(({ emails }) => emails).filter(({ status }) => status === "queued").length;
  return <>
    {campaign.status === "active" && <Button pending={pending === "pause"} pendingLabel="Pausing…" onClick={() => void run("pause")}>Pause</Button>}
    {campaign.status === "paused" && <Button variant="primary" pending={pending === "resume"} pendingLabel="Continuing…" onClick={() => void run("resume")}>Continue sending</Button>}
    <Button variant="quiet" onClick={() => { setError(""); setAsking(true); }}>{campaign.editable ? "Delete draft" : "Cancel campaign"}</Button>
    {error && !asking && <Notice tone="danger" live>{error}</Notice>}
    <ConfirmDialog open={asking} tone="danger" pending={pending === "cancel"} error={error || undefined} cancelLabel="Go back" onCancel={() => { setAsking(false); setError(""); }} onConfirm={() => void (campaign.editable ? deleteDraft() : run("cancel"))}
      title={campaign.editable ? "Delete this draft?" : "Cancel this campaign?"} pendingLabel={campaign.editable ? "Deleting…" : "Cancelling…"} confirmLabel={campaign.editable ? "Delete draft" : "Cancel campaign"}
      description={campaign.editable ? "Nothing was sent. You cannot get the draft back."
        : `${waiting ? `${plural(waiting, "waiting email")} will not be sent. ` : ""}Emails that were already sent stay sent. You cannot start this campaign again.`} />
  </>;
}
