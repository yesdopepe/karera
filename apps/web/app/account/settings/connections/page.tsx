import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Section } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { deliveryPolicy } from "@/server/campaigns/eligibility";
import { db } from "@/server/db/client";
import { createGmailProvider } from "@/server/mail/connection";

import { asJson } from "../../campaigns/as-json";
import { GmailConnection } from "../../campaigns/gmail-connection";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gmail | Karera" };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const { error } = await searchParams;
  const gmail = await createGmailProvider(db).status(session.user.id);
  return <Section id="gmail" title="Gmail" description="Karera sends approved emails from your own address.">
    <GmailConnection initial={asJson({ ...gmail, delivery: deliveryPolicy().mode })} returnTo="/account/settings/connections"
      returnedError={typeof error === "string" ? error : undefined} />
  </Section>;
}
