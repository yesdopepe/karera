// Pure, server-side validation. No model call, source fetch, storage, or ATS
// action. Build from owner-approved context and server-observed listings only.
import { createHash } from "node:crypto";
import { z } from "zod";
import { applicationPreviewHref, leverApplicationPreviewHref } from "../../app/account/leads/search-state";
import { isLeverBoard, type LeverBoard } from "../leads/lever-boards";

const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const text = (max: number) => z.string().min(1).max(max).refine(value => value.trim().length > 0);
export const jobRankingLimits = { candidates: 12, contextItems: 18, recommendations: 6, reasonsPerJob: 3 } as const;
const citationFields = ["title", "location", "workplace", "description"] as const;
const inputContext = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("fact"), recordId: digest, field: text(48), value: text(320) }),
  z.strictObject({ kind: z.literal("preference"), field: z.enum(["role", "location", "work_mode"]), value: text(100) }),
]);
const post = z.strictObject({
  id: text(100), provider: z.enum(["Greenhouse", "Lever"]), url: text(240),
  // Current normalized listing version, not a model-generated ID.
  sourceVersion: digest, observedAt: z.iso.datetime(),
  company: text(100), title: text(200), location: text(250).nullable(),
  workplace: text(100).nullable(), description: text(900).nullable(),
});
const input = z.strictObject({
  approvedMemoryRevision: z.uuid().nullable(),
  // Canonical fingerprint of explicitly confirmed preferences, if selected.
  confirmedPreferencesVersion: digest.nullable(),
  scopePartial: z.boolean(),
  context: z.array(inputContext).min(1).max(jobRankingLimits.contextItems),
  listings: z.array(post).min(1).max(jobRankingLimits.candidates),
});
export type JobRankingInput = z.infer<typeof input>;
type Posting = z.infer<typeof post>;
type CandidateContext = z.infer<typeof inputContext>;
export type JobRankPostingIdentity =
  | { provider: "Greenhouse"; board: "gitlab"; postingId: string }
  | { provider: "Lever"; board: LeverBoard; postingId: string };

type KnownPosting = Posting & { identity: JobRankPostingIdentity; sourceUrl: string; reviewHref: string };
function knownPosting(posting: Posting): KnownPosting | null {
  // Use the same allowlist and ID-vs-path check as the existing review action.
  const reviewHref = posting.provider === "Greenhouse" ? applicationPreviewHref(posting) : leverApplicationPreviewHref(posting);
  if (!reviewHref) return null;
  const parts = reviewHref.split("/");
  const postingId = parts.at(-1)!;
  const board = parts.at(-2);
  const identity: JobRankPostingIdentity | null = posting.provider === "Greenhouse"
    ? { provider: "Greenhouse", board: "gitlab", postingId }
    : board && isLeverBoard(board) ? { provider: "Lever", board, postingId } : null;
  if (!identity) return null;
  const url = new URL(posting.url);
  return { ...posting, identity, sourceUrl: url.origin + url.pathname.replace(/\/$/u, ""), reviewHref };
}

const candidateRef = z.string().regex(/^c[1-9][0-9]?$/u);
const jobRef = z.string().regex(/^j[1-9][0-9]?$/u);
const relationship = z.enum(["related_experience", "role_preference", "location_preference", "work_mode_preference"]);
const jobEvidence = z.strictObject({
  relationship,
  candidateRef,
  field: z.enum(citationFields),
  quote: text(180),
});
const uncertainties = z.enum(["requirements", "workplace", "location", "eligibility"]);
export const jobRankingModelOutput = z.strictObject({
  schemaVersion: z.literal(1),
  // Order is the model's heuristic relevance, not a probability or hiring decision.
  recommendations: z.array(z.strictObject({
    jobRef,
    reasons: z.array(jobEvidence).min(1).max(jobRankingLimits.reasonsPerJob),
    uncertainties: z.array(uncertainties).max(4),
  })).max(jobRankingLimits.recommendations),
});
export const jobRankingModelJsonSchema = () => z.toJSONSchema(jobRankingModelOutput, { target: "draft-7" });

function identityForContext(item: CandidateContext) {
  return item.kind === "fact" ? JSON.stringify([item.kind, item.recordId, item.field])
    : JSON.stringify([item.kind, item.field, item.value.normalize("NFKC").toLocaleLowerCase("en-US").trim()]);
}

type JobRankingSnapshot = {
  // Keep this snapshot server-side. Send only modelInput, never the revisions,
  // owner identity, approved record IDs, canonical URLs or original CV.
  version: string;
  source: JobRankingInput;
  jobs: Map<string, KnownPosting>;
  candidates: Map<string, CandidateContext>;
  modelInput: {
    jobs: Array<{ ref: string; title: string; company: string; location: string | null; workplace: string | null; description: string | null }>;
    context: Array<{ ref: string; kind: "fact" | "preference"; field: string; value: string }>;
  };
};

export function prepareJobRankingSnapshot(value: unknown): JobRankingSnapshot | null {
  const data = input.safeParse(value);
  if (!data.success) return null;
  const source = data.data;
  const jobs = new Map<string, KnownPosting>();
  const candidates = new Map<string, CandidateContext>();
  const seenJobs = new Set<string>();
  const seenContext = new Set<string>();
  const modelJobs: JobRankingSnapshot["modelInput"]["jobs"] = [];
  const modelContext: JobRankingSnapshot["modelInput"]["context"] = [];
  for (const listing of source.listings) {
    const verified = knownPosting(listing);
    if (!verified) return null;
    const key = JSON.stringify([verified.identity.provider, verified.identity.board, verified.identity.postingId.toLowerCase()]);
    if (seenJobs.has(key)) return null;
    seenJobs.add(key);
    const ref = "j" + (jobs.size + 1);
    jobs.set(ref, verified);
    const { title, company, location, workplace, description } = verified;
    modelJobs.push({ ref, title, company, location, workplace, description });
  }
  for (const context of source.context) {
    if ((context.kind === "fact" && !source.approvedMemoryRevision) ||
        (context.kind === "preference" && !source.confirmedPreferencesVersion) ||
        (context.kind === "preference" && context.field === "work_mode" && context.value === "any")) return null;
    const key = identityForContext(context);
    if (seenContext.has(key)) return null;
    seenContext.add(key);
    const ref = "c" + (candidates.size + 1);
    candidates.set(ref, context);
    modelContext.push({ ref, kind: context.kind, field: context.field, value: context.value });
  }
  // Confirming the same content at a more recent time is not a changed
  // listing. Changing what the model saw, the source hash, or the scope is.
  const versionedListings = source.listings.map(({ observedAt: _observedAt, ...listing }) => listing);
  const version = createHash("sha256").update(JSON.stringify({ ...source, listings: versionedListings }), "utf8").digest("hex");
  return { version, source, jobs, candidates, modelInput: { jobs: modelJobs, context: modelContext } };
}

function fitsSource(reason: z.infer<typeof jobEvidence>, context: CandidateContext) {
  if (reason.relationship === "related_experience") {
    return context.kind === "fact" && reason.field === "description";
  }
  if (context.kind !== "preference") return false;
  if (reason.relationship === "role_preference") return context.field === "role" && reason.field === "title";
  if (reason.relationship === "location_preference") return context.field === "location" && reason.field === "location";
  return context.field === "work_mode" && reason.field === "workplace";
}

type CheckedRecommendation = {
  posting: JobRankPostingIdentity;
  title: string; company: string; location: string | null;
  observedAt: string; sourceUrl: string; sourceVersion: string; reviewHref: string;
  reasons: Array<{ relationship: z.infer<typeof relationship>; context: CandidateContext;
    listingField: typeof citationFields[number]; listingQuote: string }>;
  unknowns: z.infer<typeof uncertainties>[];
};
type RankingResult = { status: "ranked"; recommendations: CheckedRecommendation[]; partial: boolean;
  considered: number; unranked: number } |
  { status: "abstained"; partial: boolean; considered: number } |
  { status: "stale_context" | "invalid_output" };

/**
 * The orchestrator rebuilds currentInput from authoritative listings and the
 * latest owner-approved context after a model call. Fresh references with a
 * changed listing/approval cannot be substituted into the old answer.
 */
export function verifyJobRankingResult(snapshot: JobRankingSnapshot, currentInput: unknown, output: unknown): RankingResult {
  const current = prepareJobRankingSnapshot(currentInput);
  if (!current || current.version !== snapshot.version) return { status: "stale_context" };
  const parsed = jobRankingModelOutput.safeParse(output);
  if (!parsed.success) return { status: "invalid_output" };
  const partial = current.source.scopePartial;
  const considered = current.jobs.size;
  if (!parsed.data.recommendations.length) return { status: "abstained", partial, considered };
  const found = new Set<string>();
  const recommendations: CheckedRecommendation[] = [];
  for (const row of parsed.data.recommendations) {
    const listing = current.jobs.get(row.jobRef);
    if (!listing || found.has(row.jobRef) || new Set(row.uncertainties).size !== row.uncertainties.length) {
      return { status: "invalid_output" };
    }
    found.add(row.jobRef);
    const reasons: CheckedRecommendation["reasons"] = [];
    const seenReasons = new Set<string>();
    for (const reason of row.reasons) {
      const item = current.candidates.get(reason.candidateRef);
      const evidence = listing[reason.field];
      const key = JSON.stringify([reason.candidateRef, reason.field, reason.quote]);
      if (!item || !fitsSource(reason, item) || !evidence?.includes(reason.quote) || seenReasons.has(key)) {
        return { status: "invalid_output" };
      }
      seenReasons.add(key);
      reasons.push({ relationship: reason.relationship, context: item, listingField: reason.field, listingQuote: reason.quote });
    }
    const { identity: posting, title, company, location, observedAt, sourceUrl, sourceVersion, reviewHref } = listing;
    const unknowns = new Set<z.infer<typeof uncertainties>>([...row.uncertainties, "eligibility"]);
    if (!listing.description) unknowns.add("requirements");
    if (!listing.location) unknowns.add("location");
    if (!listing.workplace) unknowns.add("workplace");
    recommendations.push({ posting, title, company, location, observedAt, sourceUrl, sourceVersion, reviewHref,
      reasons, unknowns: [...unknowns] });
  }
  return { status: "ranked", recommendations, partial, considered, unranked: considered - recommendations.length };
}
