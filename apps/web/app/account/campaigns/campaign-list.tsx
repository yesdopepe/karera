"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button, Checkbox, Dialog, EmptyState, LinkButton, Notice, RecordItem, RecordList, Section, StatusTag } from "@/app/ui";

import { messageOf, mutate, query, type CampaignSummary, type Gmail } from "./api";
import { GmailConnection } from "./gmail-connection";
import { LocalTime } from "./local-time";
import { campaignReason, campaignStatus, progress } from "./words";

const refreshMs = 10_000;
const isDraft = ({ status }: CampaignSummary) => status === "draft" || status === "waiting_approval";

export function CampaignList({ initial, gmail, returnedError }: { initial: CampaignSummary[]; gmail: Gmail; returnedError?: string }) {
  const [campaigns, setCampaigns] = useState(initial);
  const [stale, setStale] = useState(false);
  const running = campaigns.some(({ status }) => status === "active");

  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      query("campaign.list", undefined, controller.signal).then((next) => { setCampaigns(next); setStale(false); })
        .catch(() => { if (!controller.signal.aborted) setStale(true); });
    }, refreshMs);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [running]);

  const drafts = campaigns.filter(isDraft);
  const started = campaigns.filter((campaign) => !isDraft(campaign));
  const lostMailbox = campaigns.filter(({ status, stopReason }) => status === "paused" && stopReason?.startsWith("gmail_")).map(({ id }) => id).join();
  return <>
    <Section id="gmail" title="Sending account"><GmailConnection initial={gmail} returnTo="/account/campaigns" returnedError={returnedError} recheck={lostMailbox || undefined} /></Section>
    {stale && <Notice tone="warning" live>Karera could not be reached, so this list may be out of date. It tries again every few seconds.</Notice>}
    {!campaigns.length && <Section id="campaigns" title="Your campaigns">
      <EmptyState headingLevel={3} title="No campaigns yet" action={<LinkButton href="/account/outreach" variant="primary">Go to Companies</LinkButton>}>
        Write an email to someone in Companies. It appears here as a draft, and nothing is sent until you have read it and approved it.
      </EmptyState>
    </Section>}
    {drafts.length > 0 && <Section id="drafts" title="Drafts" description="Read each email, choose follow-ups, then approve."
      actions={drafts.length > 1 && <CombineDrafts drafts={drafts} />}>
      <RecordList label="Drafts">{drafts.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} />)}</RecordList>
    </Section>}
    {started.length > 0 && <Section id="started" title="Approved campaigns">
      <RecordList label="Approved campaigns">{started.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} />)}</RecordList>
    </Section>}
  </>;
}

function CampaignRow({ campaign }: { campaign: CampaignSummary }) {
  const status = campaignStatus(campaign.status);
  const reason = campaign.status === "paused" || campaign.status === "failed" ? campaignReason(campaign) : null;
  return <RecordItem title={campaign.name} href={`/account/campaigns/${campaign.id}`} status={<StatusTag tone={status.tone}>{status.label}</StatusTag>} meta={progress(campaign)}>
    {reason && <p>{reason}</p>}
    {campaign.nextAt && <p>Next email about <LocalTime value={campaign.nextAt} />.</p>}
  </RecordItem>;
}

/** Several people under one approval and one daily limit. */
function CombineDrafts({ drafts }: { drafts: CampaignSummary[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // Drafts can change behind the dialog, so count only what is still listed.
  const ids = drafts.filter(({ id }) => chosen.has(id)).map(({ id }) => id);

  async function combine() {
    if (ids.length < 2) {
      setError("Choose at least two drafts.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const { campaignId } = await mutate("campaign.combine", { campaignIds: ids });
      router.push(`/account/campaigns/${campaignId}`);
    } catch (problem) {
      setError(messageOf(problem));
      setPending(false);
    }
  }

  return <>
    <Button onClick={() => { setChosen(new Set()); setError(""); setOpen(true); }}>Combine drafts</Button>
    <Dialog open={open} onClose={() => setOpen(false)} busy={pending} title="Combine drafts into one campaign"
      description="One approval, one schedule and the same follow-ups for everyone. The settings of the first draft you see here are kept. Nothing is sent."
      footer={<>
        <Button variant="primary" pending={pending} pendingLabel="Combining…" onClick={() => void combine()}>{ids.length > 1 ? `Combine ${ids.length} drafts` : "Combine drafts"}</Button>
        <Button disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
      </>}>
      {drafts.map((draft) => <Checkbox key={draft.id} label={draft.firstRecipient ? `${draft.name}: ${draft.firstRecipient}` : draft.name} checked={chosen.has(draft.id)} disabled={pending}
        onChange={(event) => {
          const next = new Set(chosen);
          if (event.currentTarget.checked) next.add(draft.id); else next.delete(draft.id);
          setChosen(next);
        }} />)}
      {error && <Notice tone="danger" live>{error}</Notice>}
    </Dialog>
  </>;
}
