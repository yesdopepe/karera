"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button, Dialog, Notice, Select, Skeleton, TextField, useToast } from "@/app/ui";
import type { ResearchView } from "@/server/research/research";

import { change, messageOf, read } from "../api";
import styles from "../outreach.module.css";

type Campaign = { id: string; name: string };
type Props = {
  open: boolean; onClose: () => void; research: ResearchView; draft: ResearchView["drafts"][number]; onChange: (next: ResearchView) => void;
};

/** Puts the checked email in a campaign draft. Approval and sending happen on the campaign page. */
export function SaveToCampaign({ open, onClose, ...rest }: Props) {
  const [busy, setBusy] = useState(false);
  return <Dialog open={open} onClose={onClose} busy={busy} title="Add to a campaign"
    description="A campaign can hold emails to several people and companies. Nothing is sent until you approve it there.">
    <SaveForm {...rest} busy={busy} setBusy={setBusy} />
  </Dialog>;
}

function SaveForm({ research, draft, onChange, busy, setBusy }: Omit<Props, "open" | "onClose"> & { busy: boolean; setBusy: (busy: boolean) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [choice, setChoice] = useState("");
  const [name, setName] = useState(() => [research.company ?? research.host, research.roleTitle].filter(Boolean).join(", ").slice(0, 120));
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    read<Campaign[]>("campaigns", undefined, controller.signal).then(setCampaigns, (reason) => {
      if (controller.signal.aborted) return;
      // A new campaign can still be created.
      setCampaigns([]);
      setError(messageOf(reason));
    });
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { campaignId } = await change<{ campaignId: string }>("saveDraft", {
        researchId: research.id, draftId: draft.id, revision: draft.revision, campaign: choice ? { id: choice } : { name },
      });
      toast({ message: "Added to the campaign. Nothing has been sent." });
      onChange({ ...research, drafts: research.drafts.map((item) => item.id === draft.id ? { ...item, campaignId } : item) });
      router.push("/account/campaigns/" + campaignId);
    } catch (reason) {
      setError(messageOf(reason));
      setBusy(false);
    }
  }

  if (!campaigns) return <Skeleton lines={2} label="Loading your campaigns…" />;
  return <form className={styles.form} onSubmit={save}>
    {campaigns.length > 0 && <Select label="Campaign" value={choice} onChange={(event) => setChoice(event.target.value)}
      options={[{ value: "", label: "New campaign" }, ...campaigns.map((campaign) => ({ value: campaign.id, label: campaign.name }))]} />}
    {!choice && <TextField label="Name of the new campaign" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />}
    {error && <Notice tone="danger" live>{error}</Notice>}
    <div><Button type="submit" variant="primary" pending={busy} pendingLabel="Adding…">Add to campaign</Button></div>
  </form>;
}
