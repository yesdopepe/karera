import type { Metadata } from "next";

import { LeadSearchWorkspace, type LeadSearchParams } from "./workspace";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Find job leads | Karera",
  robots: { index: false, follow: false },
};

export default async function LeadsPage({ searchParams }: { searchParams: Promise<LeadSearchParams> }) {
  return <LeadSearchWorkspace searchParams={await searchParams} />;
}
