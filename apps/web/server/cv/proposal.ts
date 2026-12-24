// Data contract only: no CV parser, provider, storage or external actions.
// A caller supplies normalized text blocks from one owned document revision
// and bounds request sizes before JSON decoding. Do not log those blocks.
import { createHash } from "node:crypto";
import { z } from "zod";

export const candidateMemoryLimits = {
  blocks: 128,
  blockCharacters: 4_000,
  totalCharacters: 32_000,
  records: 48,
  quoteCharacters: 420,
} as const;

const revision = z.uuid();
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const blockId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/u);
const nonBlank = (s: string) => s.trim().length > 0;
const label = (max: number) => z.string().min(1).max(max).refine(
  s => nonBlank(s) && s === s.trim() && !/[\p{Cc}\p{Cf}]/u.test(s), "Expected a clean, nonblank value",
);
const date = z.string().regex(/^(?:19\d{2}|20\d{2})(?:-(?:0[1-9]|1[0-2]))?$/u);
const endDate = z.union([date, z.literal("present")]);

export const candidateMemorySourceV1 = z.strictObject({
  documentRevision: revision,
  blocks: z.array(z.strictObject({
    id: blockId,
    text: z.string().min(1).max(candidateMemoryLimits.blockCharacters).refine(nonBlank),
  })).min(1).max(candidateMemoryLimits.blocks),
});

const evidence = z.strictObject({
  blockId,
  quote: z.string().min(1).max(candidateMemoryLimits.quoteCharacters).refine(nonBlank),
});
function cited<S extends z.ZodType>(schema: S) {
  return z.strictObject({ value: schema, evidence });
}
const period = { start: cited(date).optional(), end: cited(endDate).optional() };
const work = { contribution: cited(label(320)).optional(), outcome: cited(label(320)).optional() };
const record = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("experience"),
    employer: cited(label(120)),
    role: cited(label(120)),
    ...period,
    ...work,
  }),
  z.strictObject({
    kind: z.literal("project"),
    name: cited(label(140)),
    role: cited(label(120)).optional(),
    ...period,
    ...work,
  }),
  z.strictObject({
    kind: z.literal("skill"),
    name: cited(label(100)),
  }),
  z.strictObject({
    kind: z.literal("education"),
    institution: cited(label(140)),
    qualification: cited(label(120)),
    field: cited(label(120)).optional(),
    start: period.start,
    end: cited(date).optional(),
    status: cited(z.enum(["completed", "in_progress"])).optional(),
  }),
]);

/** Fill this shape with model output. Missing values should be omitted. */
export const candidateMemoryProposalV1 = z.strictObject({
  schemaVersion: z.literal(1),
  documentRevision: revision,
  records: z.array(record).max(candidateMemoryLimits.records),
});

export const candidateMemoryModelJsonSchema = () =>
  z.toJSONSchema(candidateMemoryProposalV1, { target: "draft-7" });

/** Parse this only at an explicit user preference update, never from CV model output. */
export const explicitCandidatePreferencesV1 = z.strictObject({
  schemaVersion: z.literal(1),
  roles: z.array(label(100)).max(12),
  locations: z.array(label(100)).max(12),
  workMode: z.enum(["any", "remote", "hybrid", "onsite"]),
});

const approval = z.strictObject({
  schemaVersion: z.literal(1),
  documentRevision: revision,
  proposalId: digest,
  recordIds: z.array(digest).min(1).max(candidateMemoryLimits.records),
});

export type CandidateMemoryProposal = z.infer<typeof candidateMemoryProposalV1>;
export type CandidateMemoryRecord = z.infer<typeof record>;
export type CandidateMemoryApproval = z.infer<typeof approval>;

type CitedFact = z.infer<ReturnType<typeof cited>>;
type Entry = { recordId: string; fact: CandidateMemoryRecord };
type CheckedProposal = {
  schemaVersion: 1;
  documentRevision: string;
  proposalId: string;
  records: Entry[];
};

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}
function normalizeIdentity(value: string | undefined) {
  if (!value) return "";
  return value.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
}
// Conservative identity: do not merge or pick a winner on conflicting
// rows. Multiple distinct roles/qualifications and dated tenures are allowed.
function keyOf(fact: CandidateMemoryRecord) {
  switch (fact.kind) {
    case "skill": return ["skill", normalizeIdentity(fact.name.value)];
    case "project": return ["project", normalizeIdentity(fact.name.value), fact.start?.value ?? ""];
    case "experience": return ["experience", normalizeIdentity(fact.employer.value),
      normalizeIdentity(fact.role.value), fact.start?.value ?? ""];
    case "education": return ["education", normalizeIdentity(fact.institution.value),
      normalizeIdentity(fact.qualification.value), normalizeIdentity(fact.field?.value), fact.start?.value ?? ""];
  }
}

function wrongOrder(start: string, end: string) {
  const precision = Math.min(start.length, end.length);
  return start.slice(0, precision) > end.slice(0, precision);
}

type ProposalError = "invalid_source" | "invalid_proposal" | "stale_revision" |
  "unsupported_evidence" | "duplicate_record" | "conflicting_record";
type Result<T, E> = { ok: true; value: T } | { ok: false; reason: E };

/**
 * Validate an LLM proposal against the server's source revision. Only exact
 * substrings of the cited block pass, and quotes are not normalized. This
 * verifies provenance, not that the quotation entails the model's value.
 * The UI must show both before the user accepts anything.
 */
export function verifyCandidateMemoryProposal(sourceInput: unknown, proposalInput: unknown):
  Result<CheckedProposal, ProposalError> {
  const source = candidateMemorySourceV1.safeParse(sourceInput);
  if (!source.success) return { ok: false, reason: "invalid_source" };
  const blocks = new Map(source.data.blocks.map(({ id, text }) => [id, text]));
  if (blocks.size !== source.data.blocks.length ||
      source.data.blocks.reduce((sum, block) => sum + block.text.length, 0) > candidateMemoryLimits.totalCharacters) {
    return { ok: false, reason: "invalid_source" };
  }
  const proposal = candidateMemoryProposalV1.safeParse(proposalInput);
  if (!proposal.success) return { ok: false, reason: "invalid_proposal" };
  const { documentRevision, records } = proposal.data;
  if (documentRevision !== source.data.documentRevision) return { ok: false, reason: "stale_revision" };

  const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const fact of records) {
    const key = JSON.stringify(keyOf(fact));
    if (seen.has(key)) return { ok: false, reason: "duplicate_record" };
    seen.add(key);
    const { kind: _kind, ...values } = fact;
    for (const field of Object.values(values) as (CitedFact | undefined)[]) {
      if (!field) continue;
      if (blocks.get(field.evidence.blockId)?.includes(field.evidence.quote) !== true) {
        return { ok: false, reason: "unsupported_evidence" };
      }
    }
    if (fact.kind !== "skill" && fact.start && fact.end && fact.end.value !== "present" &&
        wrongOrder(fact.start.value, fact.end.value)) return { ok: false, reason: "conflicting_record" };
    if (fact.kind === "education" && fact.status?.value === "in_progress" && fact.end) {
      // Expected completion is deliberately out of scope for this schema.
      return { ok: false, reason: "conflicting_record" };
    }
    entries.push({ recordId: hash([documentRevision, fact]), fact });
  }
  const proposalId = hash([documentRevision, entries.map(entry => entry.recordId).sort()]);
  return { ok: true, value: { schemaVersion: 1, documentRevision, proposalId, records: entries } };
}

type ApprovalError = ProposalError | "invalid_approval" | "stale_approval" | "revoked_record";

/**
 * Materialize approved memory from a server-authoritative source/proposal and
 * a receipt the authenticated user wrote, not the model or untrusted input.
 * The caller owns authentication, the receipt write, and current revision /
 * revocation lookup. Revocation or replacement stops historical reuse here.
 */
export function materializeCandidateMemoryApproval(input: {
  source: unknown;
  proposal: unknown;
  userApprovalReceipt: unknown;
  activeDocumentRevision: string | null;
  revokedRecordIds: ReadonlySet<string>;
}): Result<CheckedProposal, ApprovalError> {
  if (input.activeDocumentRevision === null) return { ok: false, reason: "stale_revision" };
  const checked = verifyCandidateMemoryProposal(input.source, input.proposal);
  if (!checked.ok) return checked;
  if (checked.value.documentRevision !== input.activeDocumentRevision) {
    return { ok: false, reason: "stale_revision" };
  }
  const parsed = approval.safeParse(input.userApprovalReceipt);
  if (!parsed.success) return { ok: false, reason: "invalid_approval" };
  const receipt = parsed.data;
  if (receipt.documentRevision !== checked.value.documentRevision || receipt.proposalId !== checked.value.proposalId) {
    return { ok: false, reason: "stale_approval" };
  }
  const approved = new Set(receipt.recordIds);
  const entries = checked.value.records.filter(entry => approved.has(entry.recordId));
  if (approved.size !== receipt.recordIds.length || entries.length !== approved.size) {
    return { ok: false, reason: "invalid_approval" };
  }
  if (entries.some(entry => input.revokedRecordIds.has(entry.recordId))) {
    return { ok: false, reason: "revoked_record" };
  }
  return { ok: true, value: { ...checked.value, records: entries } };
}

const storedSnapshot = z.strictObject({
  schemaVersion: z.literal(1),
  documentRevision: revision,
  proposalId: digest,
  records: z.array(z.strictObject({ recordId: digest, fact: record })).min(1).max(candidateMemoryLimits.records),
});

/**
 * Load only a vetted snapshot from the authenticated owner's store, never
 * browser/model input. Drafting can use this instead of re-reading CV text.
 * Revocation/replacement must be checked against the live owner record.
 */
export function readApprovedCandidateMemory(input: {
  storedApprovalSnapshot: unknown;
  activeDocumentRevision: string | null;
  revokedRecordIds: ReadonlySet<string>;
}): Result<CheckedProposal, "invalid_snapshot" | "stale_revision" | "revoked_record"> {
  if (input.activeDocumentRevision === null) return { ok: false, reason: "stale_revision" };
  const snapshot = storedSnapshot.safeParse(input.storedApprovalSnapshot);
  if (!snapshot.success) return { ok: false, reason: "invalid_snapshot" };
  if (snapshot.data.documentRevision !== input.activeDocumentRevision) {
    return { ok: false, reason: "stale_revision" };
  }
  const { documentRevision, records } = snapshot.data;
  if (new Set(records.map(entry => entry.recordId)).size !== records.length ||
      records.some(entry => entry.recordId !== hash([documentRevision, entry.fact]))) {
    return { ok: false, reason: "invalid_snapshot" };
  }
  if (records.some(entry => input.revokedRecordIds.has(entry.recordId))) {
    return { ok: false, reason: "revoked_record" };
  }
  return { ok: true, value: snapshot.data };
}
