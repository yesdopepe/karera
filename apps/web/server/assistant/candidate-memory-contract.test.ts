import { describe, expect, it } from "vitest";
import {
  candidateMemoryLimits, candidateMemoryModelJsonSchema, explicitCandidatePreferencesV1,
  materializeCandidateMemoryApproval, readApprovedCandidateMemory,
  verifyCandidateMemoryProposal, type CandidateMemoryProposal,
} from "./candidate-memory-contract";

const documentRevision = "08eae656-376f-4f8a-9026-ab756e3a0a74";
const replacementRevision = "ad6d0ae8-be5f-43d1-b7c8-607bd87dbd26";
const experience = "Example Studio — Platform developer\n2022-05 to 2024-02";
const project = "Meter project: added a cache to reduce redundant reads. Median response time decreased by 30%.";
const education = "North College — BSc, Computing (completed 2022).";
const skills = "Tools: Python, PostgreSQL.";
const fixture = {
  documentRevision,
  blocks: [
    { id: "p1-b1", text: experience },
    { id: "p1-b2", text: project },
    { id: "p1-b3", text: education },
    { id: "p1-b4", text: skills },
    { id: "p1-b5", text: "Example Studio — Automation assistant (2021). Newsletter project: formatted an accessibility guide." },
  ],
};

const cite = <T extends string>(value: T, blockId: string, quote: string = value) => ({
  value, evidence: { blockId, quote },
});
const [xpBlock, projectBlock, schoolBlock, skillBlock, otherBlock] = fixture.blocks.map(block => block.id);
const proposal: CandidateMemoryProposal = {
  schemaVersion: 1,
  documentRevision,
  records: [
    { kind: "experience", employer: cite("Example Studio", xpBlock), role: cite("Platform developer", xpBlock),
      start: cite("2022-05", xpBlock), end: cite("2024-02", xpBlock) },
    { kind: "experience", employer: cite("Example Studio", otherBlock), role: cite("Automation assistant", otherBlock),
      start: cite("2021", otherBlock) },
    { kind: "project", name: cite("Meter project", projectBlock),
      contribution: cite("Added an API cache", projectBlock, "added a cache to reduce redundant reads"),
      outcome: cite("Median response time decreased by 30%", projectBlock) },
    { kind: "project", name: cite("Newsletter project", otherBlock),
      contribution: cite("Formatted an accessibility guide", otherBlock, "formatted an accessibility guide") },
    { kind: "skill", name: cite("Python", skillBlock) },
    { kind: "skill", name: cite("PostgreSQL", skillBlock) },
    { kind: "education", institution: cite("North College", schoolBlock),
      qualification: cite("BSc", schoolBlock), field: cite("Computing", schoolBlock),
      status: cite("completed", schoolBlock, "completed 2022"), end: cite("2022", schoolBlock) },
  ],
};
function checked() {
  const result = verifyCandidateMemoryProposal(fixture, proposal);
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}
function approved() {
  const verified = checked();
  return {
    source: fixture,
    proposal,
    activeDocumentRevision: documentRevision,
    revokedRecordIds: new Set<string>(),
    userApprovalReceipt: {
      schemaVersion: 1, documentRevision, proposalId: verified.proposalId,
      recordIds: [verified.records[2].recordId, verified.records[4].recordId],
    },
  };
}

describe("the model extraction contract", () => {
  it("exposes JSON Schema and supports multiple roles, projects and skills, with per-field references", () => {
    const schema = candidateMemoryModelJsonSchema();
    expect(schema.required).toEqual(["schemaVersion", "documentRevision", "records"]);
    const verified = checked();
    expect(verified.records.map(entry => entry.fact.kind)).toEqual([
      "experience", "experience", "project", "project", "skill", "skill", "education",
    ]);
    expect(verified.records[2].fact).toMatchObject({
      kind: "project", outcome: { evidence: { blockId: projectBlock, quote: "Median response time decreased by 30%" } },
    });
    expect(verified).not.toHaveProperty("blocks");
    expect(verifyCandidateMemoryProposal(fixture, { ...proposal, records: [] })).toMatchObject({
      ok: true, value: { records: [] },
    });
  });

  it("rejects malformed model output, unknown fields, preferences and approval claims", () => {
    for (const output of [
      { ...proposal, schemaVersion: 2 }, { ...proposal, approved: true },
      { ...proposal, preferences: { workMode: "remote" } },
      { ...proposal, records: [{ kind: "contact", email: "fiction@example.invalid" }] },
      { ...proposal, records: [{ kind: "skill", name: "Python" }] },
      { ...proposal, records: [{ kind: "skill", name: cite("Python", skillBlock), approved: true }] },
      { ...proposal, records: [{ kind: "experience", employer: cite("Example Studio", xpBlock) }] },
    ]) expect(verifyCandidateMemoryProposal(fixture, output)).toEqual({ ok: false, reason: "invalid_proposal" });
    expect(explicitCandidatePreferencesV1.parse({
      schemaVersion: 1, roles: ["Platform developer"], locations: [], workMode: "hybrid",
    }).workMode).toBe("hybrid");
  });

  it("rejects missing and inexact sources, even if the quoted text exists elsewhere", () => {
    for (const name of [
      cite("Python", "unknown"), cite("Python", xpBlock), cite("Python", skillBlock, "Pythón"),
      cite("Python", skillBlock, "python"), cite("Python", skillBlock, "Python,  PostgreSQL"),
    ]) expect(verifyCandidateMemoryProposal(fixture, { ...proposal, records: [{ kind: "skill", name }] })).toEqual({
      ok: false, reason: "unsupported_evidence",
    });
  });

  it("rejects wrong revision, blank/oversize quotes, duplicate blocks and excessive overall size", () => {
    expect(verifyCandidateMemoryProposal(fixture, { ...proposal, documentRevision: replacementRevision })).toEqual({
      ok: false, reason: "stale_revision",
    });
    for (const quote of [" ", "x".repeat(candidateMemoryLimits.quoteCharacters + 1)]) {
      expect(verifyCandidateMemoryProposal(fixture, {
        ...proposal, records: [{ kind: "skill", name: cite("Python", skillBlock, quote) }],
      })).toEqual({ ok: false, reason: "invalid_proposal" });
    }
    for (const blocks of [
      [fixture.blocks[0], fixture.blocks[0]],
      Array.from({ length: 9 }, (_, i) => ({ id: "too-large-" + i, text: "x".repeat(4_000) })),
    ]) expect(verifyCandidateMemoryProposal({ ...fixture, blocks }, proposal)).toEqual({
      ok: false, reason: "invalid_source",
    });
    expect(verifyCandidateMemoryProposal(fixture, {
      ...proposal, records: Array(candidateMemoryLimits.records + 1).fill(proposal.records[0]),
    })).toEqual({ ok: false, reason: "invalid_proposal" });
  });

  it("rejects duplicate/conflicting records and impossible periods without deriving missing dates", () => {
    expect(verifyCandidateMemoryProposal(fixture, {
      ...proposal, records: [proposal.records[4], { kind: "skill", name: cite("ＰＹＴＨＯＮ", skillBlock, "Python") }],
    })).toEqual({ ok: false, reason: "duplicate_record" });
    const role = proposal.records[0];
    expect(verifyCandidateMemoryProposal(fixture, {
      ...proposal, records: [role, { ...role, outcome: cite("Faster API", projectBlock, "Median response time decreased by 30%") }],
    })).toEqual({ ok: false, reason: "duplicate_record" });
    expect(verifyCandidateMemoryProposal(fixture, {
      ...proposal, records: [{ ...role, start: cite("2024-02", xpBlock), end: cite("2022-05", xpBlock) }],
    })).toEqual({ ok: false, reason: "conflicting_record" });
  });
});

describe("user-approved reuse", () => {
  it("requires an explicit receipt and returns only its selected records", () => {
    expect(materializeCandidateMemoryApproval({ ...approved(), userApprovalReceipt: null })).toEqual({
      ok: false, reason: "invalid_approval",
    });
    const result = materializeCandidateMemoryApproval(approved());
    expect(result.ok && result.value.records.map(entry => entry.fact.kind)).toEqual(["project", "skill"]);
  });

  it("binds each ID and receipt to the document and exact typed proposal, not extraction order", () => {
    expect(materializeCandidateMemoryApproval({
      ...approved(), proposal: { ...proposal, records: [...proposal.records].reverse() },
    }).ok).toBe(true);
    expect(materializeCandidateMemoryApproval({
      ...approved(),
      proposal: { ...proposal, records: proposal.records.map((fact, index) => index === 2 ?
        { ...fact, contribution: cite("Implemented caching", projectBlock, "added a cache to reduce redundant reads") } : fact) },
    })).toEqual({ ok: false, reason: "stale_approval" });
  });

  it("blocks a replaced/removed CV, revoked record and stale/forged selections", () => {
    for (const activeDocumentRevision of [replacementRevision, null]) {
      expect(materializeCandidateMemoryApproval({ ...approved(), activeDocumentRevision })).toEqual({
        ok: false, reason: "stale_revision",
      });
    }
    const request = approved();
    const picked = request.userApprovalReceipt.recordIds[0];
    expect(materializeCandidateMemoryApproval({ ...request, revokedRecordIds: new Set([picked]) })).toEqual({
      ok: false, reason: "revoked_record",
    });
    expect(materializeCandidateMemoryApproval({
      ...request, userApprovalReceipt: { ...request.userApprovalReceipt, documentRevision: replacementRevision },
    })).toEqual({ ok: false, reason: "stale_approval" });
    for (const recordIds of [[picked, picked], ["f".repeat(64)]]) {
      expect(materializeCandidateMemoryApproval({
        ...request, userApprovalReceipt: { ...request.userApprovalReceipt, recordIds },
      })).toEqual({ ok: false, reason: "invalid_approval" });
    }
  });
});

it("reads an approved snapshot without the original document and fails closed on later changes", () => {
  const accepted = materializeCandidateMemoryApproval(approved());
  if (!accepted.ok) throw new Error(accepted.reason);
  const input = {
    storedApprovalSnapshot: accepted.value, activeDocumentRevision: documentRevision, revokedRecordIds: new Set<string>(),
  };
  expect(readApprovedCandidateMemory(input)).toEqual(accepted);
  expect(readApprovedCandidateMemory({ ...input, activeDocumentRevision: replacementRevision })).toEqual({
    ok: false, reason: "stale_revision",
  });
  expect(readApprovedCandidateMemory({ ...input, revokedRecordIds: new Set([accepted.value.records[0].recordId]) })).toEqual({
    ok: false, reason: "revoked_record",
  });
  expect(readApprovedCandidateMemory({
    ...input,
    storedApprovalSnapshot: {
      ...accepted.value,
      records: accepted.value.records.map((entry, index) => index === 0 ? {
        ...entry, fact: { ...entry.fact, contribution: cite("Invented value", projectBlock) },
      } : entry),
    },
  })).toEqual({ ok: false, reason: "invalid_snapshot" });
});
