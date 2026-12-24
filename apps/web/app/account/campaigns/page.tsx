import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PageHeader } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { deliveryPolicy } from "@/server/campaigns/eligibility";
import { listCampaigns } from "@/server/campaigns/view";
import { db } from "@/server/db/client";
import { createGmailProvider } from "@/server/mail/connection";

import { CampaignList } from "./campaign-list";
import { asJson } from "./as-json";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Campaigns | Karera" };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const { error } = await searchParams;
  const [campaigns, gmail] = await Promise.all([listCampaigns(db, session.user.id), createGmailProvider(db).status(session.user.id)]);
  return <>
    <PageHeader title="Campaigns" description="Emails you approve, sent from your own Gmail. Follow-ups stop as soon as someone replies." />
    <CampaignList initial={asJson(campaigns)} gmail={asJson({ ...gmail, delivery: deliveryPolicy().mode })}
      returnedError={typeof error === "string" ? error : undefined} />
  </>;
}
