import type { Metadata } from "next";

import { LeverReview } from "../../review";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Review Lever application questions | Karera",
  robots: { index: false, follow: false },
};

export default async function LeverReviewPage({ params }: { params: Promise<{ board: string; jobId: string }> }) {
  const { board, jobId } = await params;
  return <LeverReview board={board} jobId={jobId} />;
}
