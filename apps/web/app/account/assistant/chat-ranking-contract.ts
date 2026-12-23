import { applicationPreviewHref, leverApplicationPreviewHref } from "../../../server/leads/application-links";
import { assistantWorkspaceHref } from "./workspace-href";

export type RankingChoice = { recordId: string; field: string };
export type RankingPreferences = { role: string; location: string; workMode: "any" | "remote" | "hybrid" | "onsite" };

const reasonLabels = {
  related_experience: "Related to your approved CV facts",
  role_preference: "Related to the role you asked for",
  location_preference: "Related to the location you asked for",
  work_mode_preference: "Related to your workplace preference",
} as const;
const unknownLabels = {
  requirements: "Other requirements not verified",
  workplace: "Work setup not verified",
  location: "Location not verified",
  eligibility: "Eligibility not determined",
} as const;
const statusMessages = {
  "no-matches": "No openings matched that preference on the supported boards checked. Try another preference.",
  "sources-unavailable": "The job boards couldn’t be checked right now. Nothing was ranked.",
  "provider-unavailable": "Together AI couldn’t rank the openings. No recommendations were generated.",
  "rate-limited": "Ranking is limited right now. Try again later.",
  "approval-invalid": "This CV review expired or changed. Check the excerpt again before ranking.",
  "approval-used": "That one-time ranking permission has already been used.",
  "stale-context": "The postings or approved facts changed during ranking. Nothing was shown. Review your choices and try again.",
  "invalid-request": "These choices couldn’t be used for ranking. Check your preference and CV facts.",
  "unavailable": "Ranking isn’t available right now. No recommendations were generated.",
} as const;

export type RankingStatus = keyof typeof statusMessages;
type Job = {
  key: string;
  title: string;
  company: string;
  provider: "Greenhouse" | "Lever";
  location: string | null;
  sourceUrl: string;
  reviewHref: string;
  applicationEvidence?: { scope: string; capability: string };
  reasons: { label: string; quote: string }[];
  unknowns: string[];
};
export type RankingResult =
  | { status: "ranked"; considered: number; unranked: number; partial: boolean; jobs: Job[] }
  | { status: "abstained"; considered: number; partial: boolean }
  | { status: RankingStatus; message: string; partial: boolean };

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const bounded = (value: unknown, max: number): value is string =>
  typeof value === "string" && Boolean(value.trim()) && value.length <= max;
const rankApplicationEvidence = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 40 && value.length <= 65_536 && /^[A-Za-z0-9_-]+$/u.test(value);
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 12;

export function rankIssue(status: RankingStatus = "unavailable", partial = false): RankingResult {
  return { status, message: statusMessages[status], partial };
}

export function readRankingApproval(value: unknown): string | null {
  if (!object(value) || value.status !== "context-approved" || !bounded(value.approvalCapability, 60_000) ||
      !bounded(value.expiresAt, 100) || !(Date.parse(value.expiresAt) > Date.now())) return null;
  return value.approvalCapability;
}

function readJob(value: unknown): Job | null {
  if (!object(value) || !object(value.posting) || !bounded(value.title, 200) || !bounded(value.company, 100) ||
      !(value.location === null || bounded(value.location, 250)) || !bounded(value.sourceUrl, 240) ||
      !Array.isArray(value.reasons) || !value.reasons.length || value.reasons.length > 3 ||
      !Array.isArray(value.unknowns) || value.unknowns.length > 4) return null;
  const { provider, board, postingId } = value.posting;
  if (!bounded(board, 40) || !bounded(postingId, 64) ||
      (provider !== "Greenhouse" && provider !== "Lever") || (provider === "Greenhouse" && board !== "gitlab")) return null;
  const key = [provider.toLowerCase(), board, postingId].join(":");
  const input = { id: key, provider, url: value.sourceUrl };
  const review = provider === "Greenhouse" ? applicationPreviewHref(input) : leverApplicationPreviewHref(input);
  if (!review || review !== value.reviewHref) return null;
  const source = new URL(value.sourceUrl);
  if (source.username || source.password || source.port || source.search || source.hash) return null;
  const reasons: Job["reasons"] = [];
  for (const reason of value.reasons) {
    if (!object(reason) || typeof reason.relationship !== "string" || !Object.hasOwn(reasonLabels, reason.relationship) ||
        !bounded(reason.listingQuote, 180)) return null;
    reasons.push({ label: reasonLabels[reason.relationship as keyof typeof reasonLabels], quote: reason.listingQuote });
  }
  const unknowns = new Set<string>();
  for (const unknown of value.unknowns) {
    if (typeof unknown !== "string" || !Object.hasOwn(unknownLabels, unknown)) return null;
    unknowns.add(unknownLabels[unknown as keyof typeof unknownLabels]);
  }
  unknowns.add(unknownLabels.eligibility);
  return {
    key, provider, title: value.title, company: value.company, location: value.location, reasons,
    sourceUrl: source.href, reviewHref: assistantWorkspaceHref(review, { inlineApplication: true }), unknowns: [...unknowns],
    ...(rankApplicationEvidence(value.applicationEvidence) ? {
      applicationEvidence: { scope: review.slice("/account/application-preview/".length), capability: value.applicationEvidence },
    } : {}),
  };
}

export function readRankingResult(value: unknown): RankingResult {
  if (!object(value) || typeof value.status !== "string") return rankIssue();
  if (Object.hasOwn(statusMessages, value.status)) return rankIssue(value.status as RankingStatus, value.partial === true);
  if (typeof value.partial !== "boolean" || !count(value.considered) || value.considered < 1) return rankIssue();
  if (value.status === "abstained") return { status: "abstained", partial: value.partial, considered: value.considered };
  if (value.status !== "ranked" || !count(value.unranked) || !Array.isArray(value.recommendations) ||
      value.recommendations.length < 1 || value.recommendations.length > 6 ||
      value.recommendations.length + value.unranked !== value.considered) return rankIssue();
  const jobs: Job[] = [];
  const seen = new Set<string>();
  for (const recommendation of value.recommendations) {
    const job = readJob(recommendation);
    if (!job || seen.has(job.key.toLowerCase())) return rankIssue();
    seen.add(job.key.toLowerCase());
    jobs.push(job);
  }
  return { status: "ranked", considered: value.considered, unranked: value.unranked, partial: value.partial, jobs };
}
