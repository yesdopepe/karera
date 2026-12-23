import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EmptyState, LinkButton, PageHeader } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity | Karera" };

export default async function Page() {
  if (!(await getServerSession())) redirect("/sign-in");
  return <>
    <PageHeader title="Activity" />
    <EmptyState title="See what is waiting for you"
      action={<LinkButton href="/account/assistant?pending=1" variant="primary">Open pending reviews</LinkButton>}>
      The assistant lists applications and drafts that need your decision.
    </EmptyState>
  </>;
}
