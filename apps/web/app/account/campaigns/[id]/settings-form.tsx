"use client";

import { useState, type FormEvent } from "react";

import { Actions, Button, Notice, Select, Switch, TextArea, TextField } from "@/app/ui";
import { campaignSettingsInput, defaultFollowUps, languageOf, maxDailyLimit, maxFollowUps } from "@/server/campaigns/contract";

import { messageOf, mutate, type Campaign } from "../api";
import { plural } from "../words";
import styles from "./campaign.module.css";

type Values = { name: string; dailyLimit: string; followUpEnabled: boolean; steps: { delayDays: string; body: string }[]; startAt: string };

/** `datetime-local` has no time zone, so it is written and read in the person's own. */
function toLocalInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const valuesOf = (campaign: Campaign): Values => ({
  name: campaign.name, dailyLimit: String(campaign.dailyLimit), followUpEnabled: campaign.followUpEnabled, startAt: toLocalInput(campaign.startAt),
  steps: campaign.steps.map(({ delayDays, body }) => ({ delayDays: String(delayDays), body })),
});

export const settingsKey = (campaign: Campaign) => JSON.stringify([campaign.name, campaign.dailyLimit, campaign.followUpEnabled, campaign.startAt, campaign.steps]);

/** Mounted with `settingsKey`, so it starts over from what was saved. */
export function SettingsForm({ campaign, onSaved, onDirtyChange }: {
  campaign: Campaign; onSaved: (campaign: Campaign) => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const [saved] = useState(() => valuesOf(campaign));
  const [values, setValues] = useState(saved);
  const [scheduled, setScheduled] = useState(Boolean(campaign.startAt));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);
  const suggested = defaultFollowUps[languageOf(campaign.people[0]?.draft?.body ?? "")];
  const dirty = scheduled !== Boolean(saved.startAt) || JSON.stringify(values) !== JSON.stringify(saved);

  function change(next: Partial<Values>, nowScheduled = scheduled) {
    const merged = { ...values, ...next };
    setValues(merged);
    setScheduled(nowScheduled);
    onDirtyChange(nowScheduled !== Boolean(saved.startAt) || JSON.stringify(merged) !== JSON.stringify(saved));
  }
  function discard() {
    setValues(saved);
    setScheduled(Boolean(saved.startAt));
    setErrors({});
    setFailure("");
    onDirtyChange(false);
  }
  const changeStep = (index: number, next: Partial<Values["steps"][number]>) =>
    change({ steps: values.steps.map((step, at) => at === index ? { ...step, ...next } : step) });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const start = scheduled && values.startAt ? new Date(values.startAt) : null;
    const found: Record<string, string> = {};
    if (scheduled && !start) found.startAt = "Choose a date and time.";
    else if (start && start.getTime() < Date.now()) found.startAt = "Choose a time that has not passed.";
    const parsed = campaignSettingsInput.safeParse({
      campaignId: campaign.id, name: values.name, dailyLimit: Number(values.dailyLimit), followUpEnabled: values.followUpEnabled,
      // Switched off, the texts are hidden, so an unfinished one must not block saving without a word.
      steps: values.followUpEnabled ? values.steps.map(({ delayDays, body }) => ({ delayDays: Number(delayDays), body })) : campaign.steps, startAt: start?.toISOString() ?? null,
    });
    if (!parsed.success) for (const issue of parsed.error.issues) found[issue.path.join(".")] ??= issue.message;
    if (found.dailyLimit) found.dailyLimit = `Enter a whole number from 1 to ${maxDailyLimit}.`;
    values.steps.forEach((_, index) => { if (found[`steps.${index}.delayDays`]) found[`steps.${index}.delayDays`] = "Enter a whole number from 1 to 30."; });
    setErrors(found);
    setFailure("");
    if (Object.keys(found).length || !parsed.success) return;
    setPending(true);
    try {
      const next = await mutate("campaign.updateSettings", parsed.data);
      onDirtyChange(false);
      onSaved(next);
    } catch (problem) {
      setFailure(messageOf(problem));
      setPending(false);
    }
  }

  return <form className={styles.settings} onSubmit={(event) => void save(event)} noValidate aria-label="Campaign settings">
    <TextField label="Campaign name" hint="Only you see this." value={values.name} maxLength={120} error={errors.name} onChange={(event) => change({ name: event.currentTarget.value })} />
    <div className={styles.pair}>
      <Select label="First email leaves" value={scheduled ? "later" : "now"} options={[{ value: "now", label: "When I approve" }, { value: "later", label: "At a time I choose" }]}
        onChange={(event) => change(event.currentTarget.value === "later" ? {} : { startAt: "" }, event.currentTarget.value === "later")} />
      {scheduled && <TextField type="datetime-local" label="Date and time" value={values.startAt} error={errors.startAt} onChange={(event) => change({ startAt: event.currentTarget.value })} />}
      <TextField type="number" inputMode="numeric" min={1} max={maxDailyLimit} label="Most emails in 24 hours" hint="Counts all your campaigns." value={values.dailyLimit} error={errors.dailyLimit}
        onChange={(event) => change({ dailyLimit: event.currentTarget.value })} />
    </div>
    <Switch label="Send follow-ups" description="Only to people who have not replied. They go in the same Gmail conversation." checked={values.followUpEnabled} onCheckedChange={(followUpEnabled) => change({ followUpEnabled })} />
    {values.followUpEnabled && <ol className={styles.steps}>
      {values.steps.map((step, index) => <li key={index}>
        <fieldset className={styles.step}>
          <legend>Follow-up {index + 1}</legend>
          <TextField type="number" inputMode="numeric" min={1} max={30} className={styles.short} label="Days after the email before it" value={step.delayDays}
            error={errors[`steps.${index}.delayDays`]} onChange={(event) => changeStep(index, { delayDays: event.currentTarget.value })} />
          <TextArea label="Text" rows={6} hint="Write {name} where you want the person’s name." value={step.body} error={errors[`steps.${index}.body`]}
            onChange={(event) => changeStep(index, { body: event.currentTarget.value })} />
          {values.steps.length > 1 && <Button variant="quiet" onClick={() => change({ steps: values.steps.filter((_, at) => at !== index) })}>Remove follow-up {index + 1}</Button>}
        </fieldset>
      </li>)}
    </ol>}
    {failure && <Notice tone="danger" live>{failure}</Notice>}
    <Actions>
      <Button type="submit" variant={dirty ? "primary" : "secondary"} pending={pending} pendingLabel="Saving…" disabled={!dirty}>Save settings</Button>
      {dirty && <Button disabled={pending} onClick={discard}>Discard changes</Button>}
      {values.followUpEnabled && values.steps.length < maxFollowUps &&
        <Button onClick={() => change({ steps: [...values.steps, { delayDays: String(suggested.delayDays), body: suggested.body }] })}>Add a follow-up</Button>}
      {dirty && <span className={styles.note}>{values.followUpEnabled ? `${plural(values.steps.length, "follow-up")}, not saved yet` : "Not saved yet"}</span>}
    </Actions>
  </form>;
}
