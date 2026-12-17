// Reuse only the existing bounded public reads. No CV, profile, or new hosts.
import { findPublicLeads } from "../leads/public-leads";
import { captureJobs } from "../leads/job-corpus";
import type { RankingProof } from "./job-ranking-capability";
import { jobRankingLimits, type JobRankingInput } from "./job-ranking-contract";

type PublicResult =
  | { status: "found"; partial: boolean; listings: JobRankingInput["listings"] }
  | { status: "no-matches"; partial: boolean }
  | { status: "sources-unavailable" };

export async function readJobRankingSources(
  preferences: RankingProof["preferences"],
  deps: { filtered?: typeof findPublicLeads; content?: typeof captureJobs } = {},
): Promise<PublicResult> {
  const { role: keyword, location, workMode } = preferences;
  const locationQuery = [location, workMode === "any" ? "" : workMode === "onsite" ? "on-site" : workMode]
    .filter(Boolean).join(" ");
  const [filteredResult, capturedResult] = await Promise.allSettled([
    (deps.filtered ?? findPublicLeads)({ keyword, location: locationQuery }),
    (deps.content ?? captureJobs)(),
  ]);
  if (filteredResult.status !== "fulfilled" ||
      !filteredResult.value.sources.some(source => source.status === "ok")) return { status: "sources-unavailable" };
  const filtered = filteredResult.value;
  const captured = capturedResult.status === "fulfilled" ? capturedResult.value : null;
  const byId = new Map(captured?.jobs.map(job => [job.id, job]));
  const partial = filtered.sources.some(source => source.status !== "ok") ||
    !captured || captured.sources.some(source => source.status !== "ok");
  if (!filtered.jobs.length) return { status: "no-matches", partial };
  if (!captured || !captured.sources.some(source => source.status === "ok")) return { status: "sources-unavailable" };
  const listings: JobRankingInput["listings"] = [];
  for (const lead of filtered.jobs.slice(0, jobRankingLimits.candidates)) {
    const details = byId.get(lead.id);
    if (!details || details.url !== lead.url || details.provider !== lead.provider ||
        details.content.title !== lead.title || details.content.location !== lead.location ||
        details.content.company !== lead.company) continue;
    // Cached search results that are no longer in the fresh allowlisted
    // capture cannot become recommendations. Missing description stays unknown.
    const workplace = details.content.workplaceType ?? null;
    const description = details.content.description?.slice(0, 900).trimEnd() || null;
    listings.push({ id: lead.id, provider: lead.provider, url: lead.url, company: lead.company,
      title: lead.title, location: lead.location, workplace, description,
      sourceVersion: details.contentSha256, observedAt: details.fetchedAt });
  }
  return listings.length
    ? { status: "found", listings, partial: partial || listings.length < Math.min(filtered.jobs.length, jobRankingLimits.candidates) }
    : { status: "sources-unavailable" };
}
