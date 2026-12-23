import type { Metadata } from "next";

import { LeadSearchWorkspace, type LeadSearchParams } from "../leads/workspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Jobs | Karera" };

export default async function JobsPage({ searchParams }: { searchParams: Promise<LeadSearchParams> }) {
  return <LeadSearchWorkspace searchParams={await searchParams} />;
}
