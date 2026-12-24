import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { EmptyState, LinkButton, PageHeader } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { viewResearch } from "@/server/research/research";

import { ResearchWorkspace } from "./workspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Company research | Karera" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const id = z.uuid().safeParse((await params).id);
  const research = id.success ? await viewResearch(db, session.user.id, id.data) : null;
  if (!research) {
    return <>
      <PageHeader title="Company not found" back={{ href: "/account/outreach", label: "Companies" }} />
      <EmptyState title="This research no longer exists" action={<LinkButton href="/account/outreach" variant="primary">Choose a company</LinkButton>}>
        It may have been deleted, or it belongs to another account.
      </EmptyState>
    </>;
  }
  return <ResearchWorkspace key={research.id} initial={research} />;
}
