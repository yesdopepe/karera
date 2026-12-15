import type { Metadata } from "next";
import { OutreachWorkspace } from "./workspace";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Outreach pilot | Karera",
  robots: { index: false, follow: false },
};

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ draft?: string | string[] }> }) {
  const { draft } = await searchParams;
  return <OutreachWorkspace draft={draft} />;
}
