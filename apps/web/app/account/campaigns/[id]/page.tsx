import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { getServerSession } from "@/server/auth/session";
import { CampaignError } from "@/server/campaigns/drafts";
import { deliveryPolicy } from "@/server/campaigns/eligibility";
import { readCampaign } from "@/server/campaigns/view";
import { db } from "@/server/db/client";
import { createGmailProvider } from "@/server/mail/connection";

import { asJson } from "../as-json";
import { CampaignDetail } from "./campaign-detail";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Campaign | Karera" };

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string | string[] }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const gmail = await createGmailProvider(db).status(session.user.id);
  const campaign = await readCampaign(db, { userId: session.user.id, userName: session.user.name }, id, gmail).catch((problem: unknown) => {
    if (problem instanceof CampaignError && problem.code === "NOT_FOUND") notFound();
    throw problem;
  });
  return <CampaignDetail initial={asJson(campaign)} gmail={asJson({ ...gmail, delivery: deliveryPolicy().mode })} returnedError={typeof error === "string" ? error : undefined} />;
}
