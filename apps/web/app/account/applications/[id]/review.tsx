"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Actions, Button, Checkbox, ConfirmDialog, DescriptionList, LinkButton, Notice, PageHeader, Section, StatusTag } from "@/app/ui";
import type { ApplicationView, ReviewField } from "@/server/applications/view";

import styles from "../applications.module.css";
import { call, messageOf } from "../rpc";
import { explain, groupOf, nothingSent, providerNames, statusTag } from "../status-text";
import { AnswerField, canAnswer, CopyButton, origin, readable, type Change } from "./answer-field";

const settingsHref = "/account/settings/profile";
type Dialog = "submit" | "cancel" | "submitted" | null;

export function ApplicationReview({ initial, canDraft }: { initial: ApplicationView; canDraft: boolean }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [changes, setChanges] = useState<Record<string, Change>>({});
  const [draft, setDraft] = useState(initial.draftWithAi);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const status = useRef<HTMLDivElement>(null);
  const { id, company, status: stage } = view;
  const provider = providerNames[view.provider];
  const working = groupOf(view) === "working";
  const changed = Object.keys(changes).length;

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => {
      call<ApplicationView>("get", { id }, "query").then((next) => { setView(next); setOffline(false); }, () => setOffline(true));
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [working, id]);

  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  /** Runs one action, then shows what the server now has. */
  async function act(name: string, work: () => Promise<unknown>, done?: () => void) {
    setPending(name);
    setError("");
    try {
      await work();
      setView(await call<ApplicationView>("get", { id }, "query"));
      setDialog(null);
      done?.();
      status.current?.focus();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setPending(null);
    }
  }
  const save = () => act("save", () => call("save", {
    id, draftWithAi: canDraft && draft,
    changes: Object.entries(changes).map(([key, change]) => ({ key, ...change })),
  }), () => setChanges({}));

  const tag = statusTag(view);
  const message = explain(view, company, provider);
  const editable = stage === "ready_for_preview" || stage === "needs_user" || stage === "failed";
  const answerable = view.fields.filter(canAnswer);
  const byHand = stage === "needs_user" && view.reason !== "missing_answers" && view.reason !== "form_changed";
  const missing = answerable.filter((field) => field.required && !readable(field.value));
  const filled = answerable.filter((field) => readable(field.value));
  // An answer the form refused must not hide among the questions nobody answered.
  const refused = answerable.filter((field) => !field.required && !readable(field.value) && field.notTaken);
  const blank = answerable.filter((field) => !field.required && !readable(field.value) && !field.notTaken);
  const manual = view.fields.filter((field) => !canAnswer(field) && !/^(?:resume|cv)$/i.test(field.key));
  const needsRefresh = changed > 0 || view.resume?.outdated === true || (view.takesResume && !view.resume && view.hasResume);

  const fields = (list: ReviewField[]) => list.map((field) => <AnswerField key={field.key} field={field} change={changes[field.key]} disabled={!editable || pending !== null}
    onChange={(change) => setChanges((current) => ({ ...current, [field.key]: change }))} />);

  return <>
    <PageHeader back={{ href: "/account/applications", label: "Applications" }} title={view.title}
      description={[company, view.location, provider].filter(Boolean).join(" · ")} status={<StatusTag tone={tag.tone}>{tag.text}</StatusTag>}
      actions={<LinkButton href={view.postingUrl} external>View job</LinkButton>} />

    <div ref={status} tabIndex={-1} className={styles.status}>
      {message && <Notice tone={message.tone} title={message.title} live={working} action={<StageAction view={view} pending={pending} byHand={byHand}
        onRetry={() => void act("save", () => call("save", { id, changes: [], draftWithAi: canDraft && draft }))}
        onWithdraw={() => void act("withdraw", () => call("withdraw", { id }))}
        onSubmitted={() => { setError(""); setDialog("submitted"); }}
        onNotReceived={() => void act("report", () => call("reportOutcome", { id, submitted: false }))} />}>{message.text}</Notice>}
      {view.confirmation && <Notice tone="neutral" title={`What ${provider} showed`}>{view.confirmation}</Notice>}
      {offline && <Notice tone="warning" live>Karera could not be reached. This page may be out of date.</Notice>}
      {error && !dialog && <Notice tone="danger" live>{error}</Notice>}
    </div>

    {byHand && filled.length > 0 && <Section id="copy" title="Answers to copy" description="Open the form in another tab and copy each answer.">
      <CopyList fields={filled} />
    </Section>}

    {missing.length > 0 && editable && <Section id="missing" title={byHand ? "Still missing" : "Answers needed"} description="The form requires these, and Karera has no approved answer.">
      <div className={styles.fields}>{fields(missing)}</div>
    </Section>}

    {refused.length > 0 && editable && <Section id="refused" title="Not accepted by the form" description="These optional answers were left out. Change them, or continue without them.">
      <div className={styles.fields}>{fields(refused)}</div>
    </Section>}

    {(filled.length > 0 || view.resume) && <Section id="answers" title={editable && !byHand ? "Check your answers" : "Your answers"}
      description={editable && !byHand ? "Change anything that is not right." : undefined}>
      <div className={styles.resume}><ResumeLine view={view} /></div>
      {editable && !byHand ? <div className={styles.fields}>{fields(filled)}</div>
        : byHand ? <details className={styles.more}><summary>Change an answer</summary><div className={styles.fields}>{fields(filled)}</div></details>
          : <DescriptionList items={filled.map((field) => ({ key: field.key, term: field.label, detail: readable(field.value) }))} />}
    </Section>}

    {editable && blank.length > 0 && <details className={styles.more}>
      <summary>Optional questions left blank ({blank.length})</summary><div className={styles.fields}>{fields(blank)}</div>
    </details>}
    {editable && manual.length > 0 && <Notice tone={manual.some(({ required }) => required) ? "warning" : "neutral"} title="Not filled by Karera">
      {manual.map(({ label, required }) => label + (required ? " (required)" : " (optional)")).join(", ")}
    </Notice>}
    {view.draftsUnavailable && editable && <Notice tone="neutral">AI drafting was not available, so open questions were left for you.</Notice>}

    {editable && view.fields.length > 0 && <div className={styles.saveBar} data-active={needsRefresh || undefined}>
      {canDraft && <Checkbox label="Draft open questions with AI" checked={draft} onChange={(event) => setDraft(event.target.checked)}
        hint="Sends the open questions and your approved work facts to Karera’s AI provider." />}
      <Actions>
        <Button variant={needsRefresh ? "primary" : "secondary"} pending={pending === "save"} pendingLabel="Saving…" onClick={() => void save()}>
          {changed ? `Save ${changed} ${changed === 1 ? "change" : "changes"} and update preview` : "Update preview"}
        </Button>
        {changed > 0 && <Button variant="quiet" onClick={() => setChanges({})} disabled={pending !== null}>Discard changes</Button>}
      </Actions>
    </div>}

    {view.screenshot && <Section id="picture" title="The filled form" description={nothingSent(view) ? "This is the employer’s page with your answers in it. It has not been sent." : "How the form looked when you reviewed it."}
      actions={<LinkButton href={`/account/applications/${id}/form-image?v=${view.screenshot}`} external>Open full size</LinkButton>}>
      <div className={styles.picture} tabIndex={0} role="region" aria-label="Picture of the filled form">
        <Image unoptimized loading="eager" src={`/account/applications/${id}/form-image?v=${view.screenshot}`} width={1100} height={1600}
          alt={`${company}’s application form with your answers filled in. The same answers are listed on this page as text.`} />
      </div>
    </Section>}

    {stage === "ready_for_preview" && <Section id="submit" title="Submit" description={`Karera opens the form again, checks that it has not changed, fills in these answers and submits it once to ${company}.`}>
      <div className={styles.submit}>
      {!view.submitEnabled && <Notice tone="warning">Submitting is switched off on this server. You can still open the form and apply yourself.</Notice>}
      {view.resume?.outdated && <Notice tone="warning">Your saved CV changed. Update the preview before you submit.</Notice>}
      {changed > 0 && <Notice tone="warning">Save your changes before you submit.</Notice>}
      <Actions>
        <Button variant="primary" disabled={!view.approvalHash || !view.submitEnabled || changed > 0 || pending !== null} onClick={() => { setError(""); setDialog("submit"); }}>Submit to {company}</Button>
        <LinkButton href={view.formUrl} external>Apply on the employer’s page instead</LinkButton>
        <Button variant="quiet" disabled={pending !== null} onClick={() => { setError(""); setDialog("submitted"); }}>I submitted it myself</Button>
      </Actions>
      </div>
    </Section>}

    {(editable || stage === "queued" || stage === "preparing") && <p className={styles.remove}>
      <Button variant="quiet" disabled={pending !== null} onClick={() => { setError(""); setDialog("cancel"); }}>Remove this application</Button>
    </p>}

    <ConfirmDialog open={dialog === "submit"} onCancel={() => setDialog(null)} title={`Submit your application to ${company}?`}
      description={`${filled.length} ${filled.length === 1 ? "answer" : "answers"}${view.resume ? ` and ${view.resume.filename}` : ""} go to ${company} through ${provider}. This cannot be undone.`}
      confirmLabel="Submit application" pendingLabel="Approving…" pending={pending === "approve"} error={error || undefined}
      onConfirm={() => void act("approve", () => call("approve", { id, expectedHash: view.approvalHash }))} />
    <ConfirmDialog open={dialog === "submitted"} onCancel={() => setDialog(null)} title="Did you submit this application?"
      description={`Karera marks it as submitted and will not send it to ${company}.`}
      confirmLabel="Yes, I submitted it" pendingLabel="Saving…" pending={pending === "report"} error={error || undefined}
      onConfirm={() => void act("report", () => call("reportOutcome", { id, submitted: true }))} />
    <ConfirmDialog open={dialog === "cancel"} onCancel={() => setDialog(null)} title="Remove this application?" tone="danger"
      description={`Karera deletes these answers and the picture of the form. ${nothingSent(view) ? "Nothing has been sent to the employer. " : ""}Your profile and saved answers stay.`}
      confirmLabel="Remove application" pendingLabel="Removing…" pending={pending === "cancel"} error={error || undefined}
      onConfirm={() => {
        setPending("cancel");
        setError("");
        call("cancel", { id }).then(() => { setChanges({}); router.push("/account/applications"); }, (failure: unknown) => { setError(messageOf(failure)); setPending(null); });
      }} />
  </>;
}

function StageAction({ view, pending, byHand, onRetry, onWithdraw, onSubmitted, onNotReceived }: {
  view: ApplicationView; pending: string | null; byHand: boolean;
  onRetry: () => void; onWithdraw: () => void; onSubmitted: () => void; onNotReceived: () => void;
}): ReactNode {
  const busy = pending !== null;
  if (view.status === "queued") return <Button pending={pending === "withdraw"} pendingLabel="Stopping…" onClick={onWithdraw}>Do not submit</Button>;
  if (view.status === "outcome_unknown") return <Actions>
    <Button disabled={busy} onClick={onSubmitted}>It was received</Button>
    <Button pending={pending === "report"} pendingLabel="Saving…" onClick={onNotReceived}>It was not received</Button>
  </Actions>;
  if (byHand) return <Actions>
    <LinkButton variant="primary" href={view.formUrl} external>Open the form</LinkButton>
    <Button disabled={busy} onClick={onSubmitted}>I submitted it</Button>
  </Actions>;
  if (view.reason === "form_changed" || (view.status === "failed" && view.reason !== "already_applied" && view.reason !== "posting_closed")) {
    return <Button variant="primary" pending={pending === "save"} pendingLabel="Starting…" onClick={onRetry}>{view.status === "failed" ? "Try again" : "Update preview"}</Button>;
  }
  if (view.reason === "missing_answers" && !view.hasResume) return <LinkButton href={settingsHref} variant="primary">Add your CV</LinkButton>;
  return null;
}

function ResumeLine({ view }: { view: ApplicationView }) {
  const { resume } = view;
  if (!view.takesResume) return <p className={styles.notes}>This form does not ask for a CV.</p>;
  if (!resume) return view.hasResume ? <Notice tone="neutral">Your CV was added after this preview. Update the preview to attach it.</Notice>
    : <Notice tone="warning" action={<LinkButton href={settingsHref}>Add your CV</LinkButton>}>No CV is saved, so none is attached.</Notice>;
  return <DescriptionList items={[{ term: "CV", detail: <>{resume.filename}{resume.outdated ? " (replaced since this preview)" : !resume.attached ? " (the form did not take this file)" : ""}</> }]} />;
}

function CopyList({ fields }: { fields: ReviewField[] }) {
  return <dl className={styles.copies}>{fields.map((field) => <div key={field.key}>
    <dt>{field.label}</dt>
    <dd>
      <div><span className={styles.copyText}>{readable(field.value)}</span>{field.source?.kind === "draft" && <p className={styles.notes}>{origin(field)}</p>}</div>
      <CopyButton text={readable(field.value)} label={field.label} />
    </dd>
  </div>)}</dl>;
}
