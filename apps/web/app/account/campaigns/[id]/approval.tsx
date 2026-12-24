"use client";

import { useState } from "react";

import { Button, ConfirmDialog, DescriptionList, Notice, Section } from "@/app/ui";

import { mutate, type Campaign } from "../api";
import { LocalTime } from "../local-time";
import { approvedCount, plural } from "../words";
import styles from "./campaign.module.css";

/** What still has to happen before this draft can be approved, in the order the person would fix it. */
function openTasks(campaign: Campaign, unsaved: boolean): string[] {
  const blocked = campaign.people.filter(({ blocker }) => blocker).map(({ name }) => name);
  return [
    ...(campaign.sender ? [] : ["Connect the Gmail account you want to send from."]),
    ...(blocked.length ? [`Remove or fix the email to ${blocked.join(", ")}.`] : []),
    ...(unsaved ? ["Save or discard your changes above, so you approve what you see."] : []),
    ...(campaign.startAt && Date.parse(campaign.startAt) < Date.parse(campaign.people[0]?.emails[0]?.plannedAt ?? campaign.startAt) ? ["The start time has passed. Choose a new one, or let the first email leave when you approve."] : []),
  ];
}

export function Approval({ campaign, unsaved, act, onApproved }: {
  campaign: Campaign; unsaved: boolean; act: (work: () => Promise<Campaign>) => Promise<string | null>; onApproved: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const tasks = openTasks(campaign, unsaved);
  const people = campaign.people.length;
  const total = campaign.people.reduce((sum, { emails }) => sum + emails.length, 0);
  const covered = approvedCount(people, total - people);
  const planned = campaign.people.flatMap(({ emails }) => emails.flatMap(({ plannedAt }) => plannedAt ? [plannedAt] : [])).sort();
  const first = campaign.startAt ? <LocalTime value={campaign.startAt} /> : "Right after you approve";

  async function approve() {
    if (!campaign.hash) return;
    const expectedHash = campaign.hash;
    setPending(true);
    const problem = await act(() => mutate("campaign.approve", { campaignId: campaign.id, expectedHash }));
    setPending(false);
    setError(problem ?? "");
    if (!problem) {
      setAsking(false);
      onApproved();
    }
  }

  return <Section id="approve" title="Approve and send" description="One approval covers the sender, the people, every word above, the schedule and the daily limit. To change any of it later, cancel and write a new draft.">
    <DescriptionList items={[
      { term: "From", detail: campaign.sender ? `${campaign.senderName}, ${campaign.sender}` : "No Gmail account connected" },
      { term: "Emails", detail: `${plural(people, "first email")}${total > people ? ` and up to ${plural(total - people, "follow-up")}` : ", no follow-ups"}` },
      { term: "First email", detail: first },
      ...(total > people && planned.length ? [{ term: "Last follow-up", detail: <>About <LocalTime value={planned.at(-1) ?? ""} show="day" />, if nobody replies</> }] : []),
      { term: "Limit", detail: `${plural(campaign.dailyLimit, "email")} in 24 hours, across all your campaigns` },
    ]} />
    <div className={styles.approve}>
      {tasks.length > 0 && <Notice tone="warning" title="Before you can approve"><ul className={styles.tasks}>{tasks.map((task) => <li key={task}>{task}</li>)}</ul></Notice>}
      <div><Button variant="primary" disabled={tasks.length > 0 || !campaign.hash} onClick={() => { setError(""); setAsking(true); }}>Approve {covered}</Button></div>
      <p className={styles.note}>A reply, a returned email or a request to stop cancels the follow-ups to that person. You can pause or cancel at any time.</p>
    </div>
    <ConfirmDialog open={asking} title={`Send to ${plural(people, "person", "people")}?`} confirmLabel={people === 1 ? `Send to ${campaign.people[0]?.name ?? "1 person"}` : `Send to ${people} people`}
      pendingLabel="Approving…" pending={pending} error={error || undefined} onCancel={() => setAsking(false)} onConfirm={() => void approve()}
      description={`You approve ${covered}. Real emails leave from ${campaign.sender ?? "your Gmail"}. An email that was sent cannot be taken back.`}>
      <ul className={styles.recipients} aria-label="Recipients">
        {campaign.people.map((person) => <li key={person.contactId}><strong>{person.name}</strong> <span>{person.email}</span></li>)}
      </ul>
    </ConfirmDialog>
  </Section>;
}
