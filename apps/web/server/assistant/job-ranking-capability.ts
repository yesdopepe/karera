// Server only. Seal proof from verified extraction, never browser-supplied facts.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { searchPreferencesSchema } from "../../app/account/onboarding/preferences";
import type { verifyCandidateMemoryProposal } from "./candidate-memory-contract";
import { jobRankingLimits, type JobRankingInput, type JobRankPostingIdentity } from "./job-ranking-contract";
import { workSources, type Sources } from "./application-agent";
import { isLeverBoard, isLeverPostingId } from "../leads/lever-boards";

const id = z.uuid();
const recordId = z.string().regex(/^[a-f0-9]{64}$/u);
const shortText = (max: number) => z.string().min(1).max(max).refine(s => s.trim().length > 0);
export const rankingProofLimit = 65_536;
export const jobRankField = z.enum(["role", "contribution", "outcome", "name", "qualification", "field"]);
export const jobRankSelection = z.strictObject({ recordId, field: jobRankField });
const workFact = jobRankSelection.extend({
  value: shortText(320), recordKind: z.enum(["experience", "project", "skill", "education"]),
});
const obviousContact = /@|https?:\/\/|www\.|(?:\+?\d[ ().-]*){10,}/iu;
const confirmedPreferences = searchPreferencesSchema.refine(input =>
  !obviousContact.test(input.role) && !obviousContact.test(input.location));
const opaque = z.string().min(40).max(rankingProofLimit).regex(/^[A-Za-z0-9_-]+$/u);
const owner = z.string().min(1).max(256);
const base = { ownerId: owner, expiresAtMs: z.number().int().positive(), documentRevision: id };
const proposal = z.strictObject({ ...base, kind: z.literal("proposal"), items: z.array(workFact).min(1).max(96) });
const approvalProof = z.strictObject({
  ...base, kind: z.literal("approval"), approvalId: id,
  preferences: confirmedPreferences,
  items: z.array(workFact).min(1).max(jobRankingLimits.contextItems),
});
const applicationSources = z.strictObject({
  role: shortText(240).optional(), skills: shortText(240).optional(), project: shortText(240).optional(),
});
const applicationProof = z.strictObject({
  ...base,
  kind: z.literal("application-evidence"),
  applicationId: id,
  postingScope: z.string().min(1).max(96),
  facts: applicationSources,
});
export type RankedApplicationEvidenceProof = z.infer<typeof applicationProof>;

export function verifiedPostingScope(posting: JobRankPostingIdentity): string | null {
  if (posting.provider === "Greenhouse") {
    return posting.board === "gitlab" && /^[1-9][0-9]{0,17}$/u.test(posting.postingId)
      ? "greenhouse/" + posting.postingId : null;
  }
  return posting.provider === "Lever" && isLeverBoard(posting.board) && isLeverPostingId(posting.postingId)
    ? "lever/" + posting.board + "/" + posting.postingId : null;
}

// Conservative bridge to the existing #159 model. No synthesized or guessed
// fact: ambiguous roles or projects stay unanswered. No education, eligibility
// or private identifiers can be inferred from this projection.
function applicationFacts(items: WorkFact[]): Sources {
  const distinct = (values: string[]) => [...new Set(values)];
  const roles = distinct(items.filter(item => item.recordKind === "experience" && item.field === "role").map(item => item.value));
  const skills = distinct(items.filter(item => item.recordKind === "skill" && item.field === "name").map(item => item.value)).join(", ");
  const contributions = items.filter(item => item.recordKind === "project" && item.field === "contribution");
  const project = contributions.length === 1 ? contributions[0].value : undefined;
  return workSources({ role: roles.length === 1 ? roles[0] : undefined, skills, project });
}

export const approveRankingRequest = z.strictObject({
  action: z.literal("approve"),
  decision: z.literal("approve-exact-ranking-context"),
  proposalCapability: opaque,
  selected: z.array(jobRankSelection).min(1).max(jobRankingLimits.contextItems - 3),
  preferences: confirmedPreferences,
});
export const rankWithApprovalRequest = z.strictObject({
  action: z.literal("rank"),
  decision: z.literal("rank-with-approved-facts-once"),
  approvalCapability: opaque,
});
export type RankApprovalRequest = z.infer<typeof approveRankingRequest>;
export type RankingProof = z.infer<typeof approvalProof>;
type CheckedProposal = Extract<ReturnType<typeof verifyCandidateMemoryProposal>, { ok: true }>["value"];
type WorkFact = z.infer<typeof workFact>;

const proposalTtl = 15 * 60_000;
const approvalTtl = 5 * 60_000;
const aad = Buffer.from("karera-private-job-ranking-v1", "utf8");

function selectionKey(input: z.infer<typeof jobRankSelection>) {
  return input.recordId + ":" + input.field;
}
function chooseItems(verified: CheckedProposal) {
  const items: WorkFact[] = [];
  for (const entry of verified.records) {
    const fields = {
      experience: ["role", "contribution", "outcome"],
      project: ["name", "contribution", "outcome"],
      skill: ["name"],
      education: ["qualification", "field"],
    } as const;
    for (const field of fields[entry.fact.kind]) {
      const cited = (entry.fact as unknown as Record<string, { value?: string }>)[field];
      const value = cited?.value;
      // Only candidate-reviewed professional values. Refuse obvious contact
      // strings here rather than silently changing the selected evidence.
      if (!value || obviousContact.test(value)) continue;
      const parsed = workFact.safeParse({ recordId: entry.recordId, field, value, recordKind: entry.fact.kind });
      if (parsed.success) items.push(parsed.data);
    }
  }
  return items;
}

export function createRankingCapabilityCodec(secret: string, clock = Date.now) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("Ranking proof secret unavailable");
  const key = Buffer.from(hkdfSync("sha256", Buffer.from(secret), aad, "aes-256-gcm", 32));

  function seal(value: unknown) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
  }
  function open(token: unknown) {
    const parsed = opaque.safeParse(token);
    if (!parsed.success) return null;
    try {
      const bytes = Buffer.from(parsed.data, "base64url");
      if (bytes.toString("base64url") !== token) return null;
      const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      decipher.setAAD(aad);
      decipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")) as unknown;
    } catch { return null; }
  }

  return {
    /** Call only from the audited extraction action using its checked provider outcome. */
    issueProposal(ownerId: string, verified: CheckedProposal) {
      const now = clock();
      const items = chooseItems(verified);
      const candidate = proposal.safeParse({
        ownerId, kind: "proposal", documentRevision: verified.documentRevision, items, expiresAtMs: now + proposalTtl,
      });
      if (!candidate.success || new Set(items.map(selectionKey)).size !== items.length) return null;
      const capability = seal(candidate.data);
      return opaque.safeParse(capability).success ? { capability,
        options: items.map(({ recordId, field }) => ({ recordId, field })),
      } : null;
    },
    approve(ownerId: string, input: RankApprovalRequest) {
      const src = proposal.safeParse(open(input.proposalCapability));
      const now = clock();
      if (!src.success || src.data.ownerId !== ownerId || src.data.expiresAtMs <= now) return null;
      const selected = new Set(input.selected.map(selectionKey));
      if (selected.size !== input.selected.length) return null;
      const items = src.data.items.filter(item => selected.has(selectionKey(item)));
      if (items.length !== selected.size) return null;
      const preferences = input.preferences;
      if (!preferences.role && !preferences.location && preferences.workMode === "any") return null;
      const expiresAtMs = Math.min(src.data.expiresAtMs, now + approvalTtl);
      const verified = approvalProof.parse({
        ownerId, kind: "approval", documentRevision: src.data.documentRevision,
        approvalId: randomUUID(), items, preferences, expiresAtMs,
      });
      return { approvalCapability: seal(verified), expiresAt: new Date(expiresAtMs).toISOString() };
    },
    // This does not grant transmission. The application action requires a
    // separate visible consent and a purpose-specific atomic receipt claim.
    issueApplicationEvidence(proof: RankingProof, exactPosting: JobRankPostingIdentity, ownerId: string) {
      const postingScope = verifiedPostingScope(exactPosting);
      if (!postingScope || proof.ownerId !== ownerId || proof.expiresAtMs <= clock()) return null;
      const facts = applicationFacts(proof.items);
      if (!Object.keys(facts).length) return null;
      const validated = applicationProof.safeParse({
        kind: "application-evidence", ownerId, documentRevision: proof.documentRevision,
        applicationId: randomUUID(), postingScope, facts, expiresAtMs: proof.expiresAtMs,
      });
      return validated.success ? seal(validated.data) : null;
    },
    readApplicationEvidence(ownerId: string, postingScope: string, token: unknown): RankedApplicationEvidenceProof | null {
      const verified = applicationProof.safeParse(open(token));
      if (!verified.success || verified.data.ownerId !== ownerId || verified.data.postingScope !== postingScope ||
          verified.data.expiresAtMs <= clock()) return null;
      return verified.data;
    },
    readApproval(ownerId: string, token: unknown): RankingProof | null {
      const verified = approvalProof.safeParse(open(token));
      if (!verified.success || verified.data.ownerId !== ownerId || verified.data.expiresAtMs <= clock()) return null;
      return verified.data;
    },
  };
}

export function rankingContext(proof: RankingProof): {
  context: JobRankingInput["context"]; confirmedPreferencesVersion: string; approvedMemoryRevision: string;
} {
  const { role, location, workMode } = proof.preferences;
  const confirmedPreferencesVersion = createHash("sha256").update(JSON.stringify([role, location, workMode]), "utf8").digest("hex");
  const context: JobRankingInput["context"] = proof.items.map(({ recordId, field, value }) => ({ kind: "fact", recordId, field, value }));
  if (role) context.push({ kind: "preference", field: "role", value: role });
  if (location) context.push({ kind: "preference", field: "location", value: location });
  if (workMode !== "any") context.push({ kind: "preference", field: "work_mode", value: workMode });
  return { context, confirmedPreferencesVersion, approvedMemoryRevision: proof.approvalId };
}
