import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EmptyState, LinkButton, PageHeader } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Applications | Karera" };

export default async function Page() {
  if (!(await getServerSession())) redirect("/sign-in");
  return <>
    <PageHeader title="Applications" />
    <EmptyState title="Start from a job" action={<LinkButton href="/account/jobs" variant="primary">Find a job</LinkButton>}>
      Pick an opening and Karera prepares the employer’s form for your review.
    </EmptyState>
  </>;
}
