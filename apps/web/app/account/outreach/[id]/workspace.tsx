"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ConfirmDialog, LinkButton, Notice, PageHeader, StatusTag, useToast } from "@/app/ui";
import type { ResearchView } from "@/server/research/research";

import { change, messageOf, read } from "../api";
import styles from "../outreach.module.css";
import { problemOf, researchStatus, shortUrl } from "../wording";
import { Contacts } from "./contacts";
import { DraftSection } from "./draft";
import { CompanyFacts, PagesRead } from "./evidence";

const isRunning = (status: ResearchView["status"]) => status !== "ready" && status !== "failed";

/** The reading, its people and its draft. The server's answer always replaces what is shown. */
export function ResearchWorkspace({ initial, startAt, onArrive, onEdited }: {
  initial: ResearchView;
  /** Opens at the email to this contact. */
  startAt?: string;
  /** Given only when the person has just asked for this email, so the focus goes there. Called once it has. */
  onArrive?: () => void;
  onEdited?: (edited: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [research, setResearch] = useState(initial);
  const [contactId, setContactId] = useState(() => startAt ?? initial.drafts[0]?.contactId ?? null);
  const [connection, setConnection] = useState("");
  const [restart, setRestart] = useState({ pending: false, error: "" });
  const [removal, setRemoval] = useState({ open: false, pending: false, error: "" });
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const running = isRunning(research.status);

  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    let timer = 0;
    const poll = async () => {
      try {
        setResearch(await read<ResearchView>("get", { researchId: initial.id }, controller.signal));
        setConnection("");
      } catch (error) {
        if (controller.signal.aborted) return;
        setConnection(messageOf(error));
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void poll(), 2_000);
    };
    timer = window.setTimeout(() => void poll(), 1_500);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [running, initial.id]);

  const goToDraft = useCallback((withFocus: boolean) => window.requestAnimationFrame(() => {
    if (withFocus) draftHeading.current?.focus({ preventScroll: true });
    draftHeading.current?.scrollIntoView({ block: "start" });
  }), []);
  const writeTo = useCallback((id: string) => {
    setContactId(id);
    // The section below changes, so take the reader there.
    goToDraft(true);
  }, [goToDraft]);

  const start = useRef(startAt ? { onArrive } : null);
  useEffect(() => {
    if (!start.current) return;
    // Read again because Karera changed it: the person may be typing the next message by now.
    goToDraft(Boolean(start.current.onArrive));
    start.current.onArrive?.();
    start.current = null;
  }, [goToDraft]);

  async function readAgain() {
    setRestart({ pending: true, error: "" });
    try {
      const { researchId } = await change<{ researchId: string }>("start", {
        website: research.website, ...(research.jobId ? { jobId: research.jobId } : research.roleTitle ? { roleTitle: research.roleTitle } : {}),
      });
      router.push("/account/outreach/" + researchId);
    } catch (error) {
      setRestart({ pending: false, error: messageOf(error) });
    }
  }

  async function remove() {
    setRemoval({ open: true, pending: true, error: "" });
    try {
      await change("remove", { researchId: research.id });
      toast({ message: "Research deleted." });
      router.push("/account/outreach");
      router.refresh();
    } catch (error) {
      setRemoval({ open: true, pending: false, error: messageOf(error) });
    }
  }

  const status = researchStatus(research.status);
  const problem = problemOf(research.problem);
  const again = <Button pending={restart.pending} pendingLabel="Starting…" onClick={readAgain}>Read again</Button>;
  const contact = research.contacts.find(({ id }) => id === contactId) ?? null;
  return <>
    <PageHeader title={research.company ?? research.host} back={{ href: "/account/outreach", label: "Companies" }}
      status={<StatusTag tone={status.tone}>{status.label}</StatusTag>}
      description={<p>
        {research.roleTitle && <>{research.jobUrl ? <a href={research.jobUrl} target="_blank" rel="noopener noreferrer">{research.roleTitle}</a> : research.roleTitle}{" · "}</>}
        <a href={research.website} target="_blank" rel="noopener noreferrer">{shortUrl(research.website)}</a>
      </p>}
      actions={<Button variant="quiet" onClick={() => setRemoval({ open: true, pending: false, error: "" })}>Delete</Button>} />

    {restart.error && <Notice tone="danger" live>{restart.error}</Notice>}
    {running && <section className={styles.progress} aria-labelledby="progress">
      <h2 id="progress">{research.status === "checking" ? "Checking facts against the pages" : "Reading the company's website"}</h2>
      <p role="status">{research.status === "queued" ? "Waiting to start. This usually takes a few seconds."
        : research.status === "checking" ? `${research.pages.length} pages read. Every fact is matched to the exact words on a page.`
          : `${research.pages.length} ${research.pages.length === 1 ? "page" : "pages"} read so far. This takes about a minute.`}</p>
      <PagesRead pages={research.pages} />
      <p className={styles.quiet}>You can leave this page. The company stays in your list of companies.</p>
      {connection && <Notice tone="warning" live>{connection}</Notice>}
    </section>}

    {!running && problem && <Notice tone={research.status === "failed" ? "danger" : "warning"} title={problem.title}
      action={<>{again}{research.status === "failed" && <LinkButton href={research.website} external variant="quiet">Open the website</LinkButton>}</>}>
      {problem.text}
    </Notice>}

    {research.status === "ready" && <>
      <Contacts research={research} selected={contact?.id ?? null} onChange={setResearch} onWrite={writeTo} />
      <DraftSection key={contact?.id ?? "none"} headingRef={draftHeading} research={research} contact={contact} onChange={setResearch} onEdited={onEdited} />
      <CompanyFacts research={research} />
    </>}

    <ConfirmDialog open={removal.open} title="Delete this research?" tone="danger" confirmLabel="Delete research" pendingLabel="Deleting…"
      description="This removes the facts and any draft that is not in a campaign. Campaigns and saved contacts stay."
      pending={removal.pending} error={removal.error} onConfirm={remove} onCancel={() => setRemoval({ open: false, pending: false, error: "" })} />
  </>;
}
