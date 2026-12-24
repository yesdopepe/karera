// Data contract only: no CV parser, provider, storage or external actions.
// A caller supplies normalized text blocks from one owned document revision
// and bounds request sizes before JSON decoding. Do not log those blocks.
import { createHash } from "node:crypto";
import { z } from "zod";

import { containsQuote, foldWords, normalizeText } from "../research/text";

export const candidateMemoryLimits = {
  blocks: 128,
  blockCharacters: 4_000,
  totalCharacters: 32_000,
  records: 48,
  quoteCharacters: 420,
  highlights: 4,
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
// What the person did there, as the CV puts it. The quote is the statement.
const work = { highlights: z.array(evidence).max(candidateMemoryLimits.highlights).optional() };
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
    // One skill, or the skills of one line, separated by commas.
    name: cited(label(300)),
  }),
  z.strictObject({
    kind: z.literal("education"),
    institution: cited(label(140)),
    qualification: cited(label(120)),
    field: cited(label(120)).optional(),
    start: period.start,
    end: period.end,
  }),
]);

/** Fill this shape with model output. Missing values should be omitted. */
export const candidateMemoryProposalV1 = z.strictObject({
  schemaVersion: z.literal(1),
  documentRevision: revision,
  records: z.array(record).max(candidateMemoryLimits.records),
});

export type CandidateMemoryProposal = z.infer<typeof candidateMemoryProposalV1>;
export type CandidateMemoryRecord = z.infer<typeof record>;

type Evidence = z.infer<typeof evidence>;
type CitedFact = { value: string; evidence: Evidence };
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

export const presentWord = /present|current|ongoing|today|\bnow\b|h[aâ]len|h[aâ]l[aâ]|g[uü]n[uü]m[uü]z|devam|şu an/iu;

/** The value has to be in the words that are quoted for it, not only near them. */
function supports(field: string, value: string, quote: string): boolean {
  if (field === "start" || field === "end") return value === "present" ? presentWord.test(quote) : quote.includes(value.slice(0, 4));
  const words = foldWords(normalizeText(quote));
  return value.split(",").every((part) => words.includes(foldWords(normalizeText(part))));
}

type ProposalError = "invalid_source" | "invalid_proposal" | "stale_revision" |
  "unsupported_evidence" | "duplicate_record" | "conflicting_record";
type Result<T, E> = { ok: true; value: T } | { ok: false; reason: E };

/**
 * Validate an LLM proposal against the server's source revision. Every quote
 * must be in the cited block, apart from line breaks and the shape of quotation
 * marks and dashes, and every value must be in its quote. The person still
 * sees both before anything is saved.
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

  const quoted = ({ blockId: id, quote }: Evidence) => containsQuote(blocks.get(id) ?? "", quote);
  const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const fact of records) {
    const key = JSON.stringify(keyOf(fact));
    if (seen.has(key)) return { ok: false, reason: "duplicate_record" };
    seen.add(key);
    const { kind: _kind, ...values } = fact;
    for (const [field, item] of Object.entries(values) as [string, CitedFact | Evidence[] | undefined][]) {
      if (!item) continue;
      const supported = Array.isArray(item) ? item.every(quoted) : quoted(item.evidence) && supports(field, item.value, item.evidence.quote);
      if (!supported) return { ok: false, reason: "unsupported_evidence" };
    }
    if (fact.kind !== "skill" && fact.start && fact.end && fact.end.value !== "present" &&
        wrongOrder(fact.start.value, fact.end.value)) return { ok: false, reason: "conflicting_record" };
    entries.push({ recordId: hash([documentRevision, fact]), fact });
  }
  const proposalId = hash([documentRevision, entries.map(entry => entry.recordId).sort()]);
  return { ok: true, value: { schemaVersion: 1, documentRevision, proposalId, records: entries } };
}

const optionalFields = { experience: ["start", "end"], project: ["role", "start", "end"], skill: [], education: ["field", "start", "end"] } as const;

/**
 * The records that pass the check above. One wrong record does not cost the
 * others, and one wrong date or highlight does not cost the job it belongs to.
 */
export function keepVerifiedRecords(source: z.infer<typeof candidateMemorySourceV1>, records: readonly CandidateMemoryRecord[]): Entry[] {
  const check = (list: readonly unknown[]) => {
    const result = verifyCandidateMemoryProposal(source, { schemaVersion: 1, documentRevision: source.documentRevision, records: list });
    return result.ok ? result.value.records : null;
  };
  let kept: Entry[] = [];
  for (const record of records) {
    const given: Record<string, unknown> = { ...record };
    const optional: readonly string[] = optionalFields[record.kind];
    let next = Object.fromEntries(Object.entries(given).filter(([field]) => field !== "highlights" && !optional.includes(field)));
    if (!check([next])) continue;
    for (const field of optional) if (given[field] && check([{ ...next, [field]: given[field] }])) next = { ...next, [field]: given[field] };
    if ("highlights" in record) next = { ...next, highlights: record.highlights?.filter((item) => check([{ ...next, highlights: [item] }])) };
    kept = check([...kept.map(({ fact }) => fact), next]) ?? kept;
  }
  return kept;
}
