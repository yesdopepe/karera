import type { Metadata } from "next";
import { CampaignWorkspace } from "../workspace";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Campaign dry run | Karera",
  robots: { index: false, follow: false },
};

export default function CampaignPage() {
  return <CampaignWorkspace />;
}
