import type { Metadata } from "next";

import { ApplicationProfileWorkspace } from "./workspace";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Application profile | Karera",
  robots: { index: false, follow: false },
};

export default function ApplicationProfilePage() {
  return <ApplicationProfileWorkspace />;
}
