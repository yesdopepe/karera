import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EmptyState, LinkButton, PageHeader } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Campaigns | Karera" };

export default async function Page() {
  if (!(await getServerSession())) redirect("/sign-in");
  return <>
    <PageHeader title="Campaigns" />
    <EmptyState title="Plan a campaign in the assistant"
      action={<LinkButton href="/account/assistant?review=campaign" variant="primary">Open the planner</LinkButton>}>
      Choose who to write to and when to follow up. You approve each message.
    </EmptyState>
  </>;
}
