"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type ComponentProps } from "react";

import { Button, Notice, Skeleton } from "@/app/ui";
import type { ChatRecords } from "@/server/chat/view";

import { call, messageOf } from "../jobs/call";
import { readCv } from "./actions";
import type { OpenRecord } from "./cards";
import { applicationTitle } from "./words";

export type OpenPanel = (OpenRecord & { /** Changes when the person asks for the email again. */ asked?: number }) | { kind: "cv" };

const wait = () => <Skeleton lines={8} />;
// Each one is a page of its own, so it is fetched when it is first opened.
const ApplicationReview = dynamic(() => import("../applications/[id]/review").then((file) => file.ApplicationReview), { loading: wait });
const CampaignDetail = dynamic(() => import("../campaigns/[id]/campaign-detail").then((file) => file.CampaignDetail), { loading: wait });
const ResearchWorkspace = dynamic(() => import("../outreach/[id]/workspace").then((file) => file.ResearchWorkspace), { loading: wait });
const CvPanel = dynamic(() => import("./cv-panel").then((file) => file.CvPanel), { loading: wait });

export const panelKey = (panel: OpenPanel) => panel.kind === "cv" ? "cv" : `${panel.kind}:${panel.id}`;

export function panelTitle(panel: OpenPanel, records: ChatRecords): string {
  if (panel.kind === "cv") return "Your CV";
  if (panel.kind === "research") return records.research[panel.id]?.company ?? "Company";
  if (panel.kind === "campaign") return records.campaigns[panel.id]?.name ?? "Campaign";
  const record = records.applications[panel.id];
  return record ? applicationTitle(record) : "Application";
}

type Loaded =
  | { kind: "application"; view: ComponentProps<typeof ApplicationReview>["initial"] }
  | { kind: "campaign"; view: ComponentProps<typeof CampaignDetail>["initial"]; gmail: ComponentProps<typeof CampaignDetail>["gmail"] }
  | { kind: "research"; view: ComponentProps<typeof ResearchWorkspace>["initial"] }
  | { kind: "cv"; view: Extract<Awaited<ReturnType<typeof readCv>>, { ok: true }>["cv"] };

async function read(panel: OpenPanel): Promise<Loaded> {
  switch (panel.kind) {
    case "application": return { kind: "application", view: await call("application.get", { id: panel.id }) };
    case "campaign": {
      const [view, gmail] = await Promise.all([
        call<ComponentProps<typeof CampaignDetail>["initial"]>("campaign.get", { campaignId: panel.id }),
        call<ComponentProps<typeof CampaignDetail>["gmail"]>("mail.status"),
      ]);
      return { kind: "campaign", view, gmail };
    }
    case "research": return { kind: "research", view: await call("outreach.get", { researchId: panel.id }) };
    case "cv": {
      const answer = await readCv();
      if (!answer.ok) throw new Error(answer.error);
      return { kind: "cv", view: answer.cv };
    }
  }
}

/** The feature's own page for a record, so what is approved here is exactly what is approved there. */
export function RecordPanel({ panel, canDraft, onArrive, onEdited }: {
  panel: OpenPanel;
  canDraft: boolean;
  /** Given until the email that the person asked for has been shown once. */
  onArrive?: () => void;
  /** An email here has changes that are not saved. */
  onEdited: (edited: boolean) => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const again = useCallback(() => { setError(""); setTries((count) => count + 1); }, []);
  useEffect(() => {
    let current = true;
    read(panel).then((next) => { if (current) setLoaded(next); }, (failure: unknown) => { if (current) setError(messageOf(failure)); });
    return () => { current = false; };
  }, [panel, tries]);

  if (error) return <Notice tone="danger" live action={<Button onClick={again}>Try again</Button>}>{error}</Notice>;
  if (!loaded) return wait();
  switch (loaded.kind) {
    case "application": return <ApplicationReview initial={loaded.view} canDraft={canDraft} />;
    case "campaign": return <CampaignDetail initial={loaded.view} gmail={loaded.gmail} returnTo={window.location.pathname} />;
    case "research": return <ResearchWorkspace initial={loaded.view} startAt={"writeTo" in panel ? panel.writeTo : undefined} onArrive={onArrive} onEdited={onEdited} />;
    case "cv": return <CvPanel {...loaded.view} />;
  }
}
