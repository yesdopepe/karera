import type { Metadata } from "next";

import { GreenhouseReview } from "../review";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Review Greenhouse application | Karera",
  robots: { index: false, follow: false },
};

export default async function GreenhouseReviewPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return <GreenhouseReview jobId={jobId} />;
}
