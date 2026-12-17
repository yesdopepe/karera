import type * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContextualReview } from "./contextual-review";
import type { ContextualPanel } from "./contextual-panel";
import { createRankingCapabilityCodec, type RankApprovalRequest } from "../../../server/assistant/job-ranking-capability";
import type { JobRankPostingIdentity } from "../../../server/assistant/job-ranking-contract";
import { verifyCandidateMemoryProposal } from "../../../server/assistant/candidate-memory-contract";

const f = vi.hoisted(() => ({
  secret: "synthetic-auth-secret-" + "x".repeat(48), session: vi.fn(), work: vi.fn(), profile: vi.fn(),
  claimProof: vi.fn(), claimModel: vi.fn(), send: vi.fn<typeof fetch>(), db: {},
}));
vi.mock("@/server/auth/session", () => ({ getServerSession: f.session }));
vi.mock("@/server/db/client", () => ({ db: f.db }));
vi.mock("@/server/assistant/together-budget", () => ({ claimTogetherAttempt: f.claimModel }));
vi.mock("@/server/assistant/application-agent", () => import("../../../server/assistant/application-agent"));
vi.mock("../../../server/auth/config", () => ({ getAuthRuntimeConfig: () => ({ secret: f.secret }) }));
vi.mock("../../../server/assistant/job-ranking-once", () => ({ claimJobRankingReceipt: f.claimProof }));
vi.mock("./profile/persistence", () => ({ getApprovedApplicationContact: f.profile }));
vi.mock("./profile/cv/persistence", () => ({ getApprovedCvFacts: f.work }));
vi.mock("./contextual-panel", () => ({ ContextualPanel: () => null }));

const fixtureProviderBearer = "synthetic-not-a-key";
const owner = "fixture-owner";
const secondOwner = "fixture-peer";
const id = "6543219874";
const scope = "greenhouse/" + id;
const question = "Describe a project you built.";
const sensitive = "Do you require visa sponsorship?";
const memory = "Built a scheduling dashboard.";
const cv = "Private letterhead. " + memory + " Unselected skill: LibreOffice.";
const documentRevision = "08eae656-376f-4f8a-9026-ab756e3a0a74";
const source = { documentRevision, blocks: [{ id: "b", text: cv }] };
const result = verifyCandidateMemoryProposal(source, {
  schemaVersion: 1, documentRevision, records: [
    { kind: "project", name: { value: "scheduling dashboard", evidence: { blockId: "b", quote: "scheduling dashboard" } },
      contribution: { value: memory, evidence: { blockId: "b", quote: memory } } },
    { kind: "skill", name: { value: "LibreOffice", evidence: { blockId: "b", quote: "LibreOffice" } } },
  ],
});
if (!result.ok) throw new Error("Could not validate fixture");
const checked = result.value;
const initial = { message: "", drafts: [] };
function makeProof(
  tokenOwner = owner,
  postingId = id,
  clock = Date.now,
  exactPosting: JobRankPostingIdentity = { provider: "Greenhouse", board: "gitlab", postingId },
) {
  const codec = createRankingCapabilityCodec(f.secret, clock);
  const proposal = codec.issueProposal(tokenOwner, checked)!;
  const request: RankApprovalRequest = {
    action: "approve", decision: "approve-exact-ranking-context", proposalCapability: proposal.capability,
    selected: [{ recordId: checked.records[0].recordId, field: "contribution" }],
    preferences: { role: "Software engineer", location: "", workMode: "any" },
  };
  const approved = codec.approve(tokenOwner, request)!;
  const proof = codec.readApproval(tokenOwner, approved.approvalCapability)!;
  return {
    application: codec.issueApplicationEvidence(proof, exactPosting, tokenOwner)!,
    ranking: approved.approvalCapability,
  };
}
function panel(postingScope = scope) {
  const rendered = ContextualReview({ ownerId: owner, labels: [question, sensitive], postingScope, jobTitle: "Fixture job" });
  if (!rendered) throw new Error("Expected an eligible panel");
  return rendered.props as React.ComponentProps<typeof ContextualPanel>;
}
function form(approval: string | undefined, proof?: string) {
  const input = new FormData();
  if (approval) input.append("share", approval);
  if (proof) input.append("applicationEvidence", proof);
  return input;
}
function completion(response: unknown) {
  return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(response) } }] });
}
function payloadAt(index: number) {
  const raw = f.send.mock.calls[index][1]?.body;
  if (typeof raw !== "string") throw new Error("Expected JSON request");
  return JSON.parse(JSON.parse(raw).messages[1].content);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", f.send);
  vi.stubEnv("KARERA_JOB_RANKING", "1");
  vi.stubEnv("KARERA_APPLICATION_AGENT", "together");
  vi.stubEnv("KARERA_ASSISTANT_TOGETHER_API_KEY", fixtureProviderBearer);
  vi.stubEnv("VERCEL_ENV", "preview");
  f.session.mockResolvedValue({ user: { id: owner } });
  f.claimProof.mockResolvedValue(true);
  f.claimModel.mockResolvedValue(true);
  f.send.mockRejectedValue(new Error("Unexpected provider call"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("uses one explicit new consent and only the approved CV selection for the same posting, never legacy facts", async () => {
  const { application } = makeProof();
  const { prepare, questions } = panel();
  expect(questions).toEqual([question]);
  f.send.mockResolvedValueOnce(completion({ steps: [{ index: 0, fields: ["project"] }] }))
    .mockResolvedValueOnce(completion({ drafts: [{ index: 0, sources: ["project"] }] }));
  expect(await prepare(initial, form("ranked-once", application))).toMatchObject({
    drafts: [{ question, sources: ["project"], answer: memory }],
  });
  expect(f.claimProof).toHaveBeenCalledExactlyOnceWith(f.db, owner, {
    approvalId: expect.any(String), expiresAtMs: expect.any(Number),
  });
  expect(payloadAt(0)).toEqual({ questions: [question], available: ["project"] });
  expect(payloadAt(1)).toEqual({ retrieved: [{ index: 0, question, evidence: { project: memory } }] });
  expect(f.work).not.toHaveBeenCalled();
  expect(f.profile).not.toHaveBeenCalled();
  f.claimProof.mockResolvedValueOnce(false);
  expect(await prepare(initial, form("ranked-once", application))).toMatchObject({
    message: expect.stringContaining("already used"), drafts: [],
  });
  expect(f.send).toHaveBeenCalledTimes(2);
});

it("rejects missing second consent, wrong owner or posting, ranking tokens, expiry and duplicate proof without model/legacy access", async () => {
  const valid = makeProof();
  const duplicate = form("ranked-once", valid.application);
  duplicate.append("applicationEvidence", valid.application);
  for (const input of [
    form(undefined, valid.application),
    form("once", valid.application),
    form("ranked-once"),
    form("ranked-once", valid.ranking),
    form("ranked-once", makeProof(secondOwner).application),
    form("ranked-once", makeProof(owner, "6543219875").application),
    form("ranked-once", makeProof(owner, id, () => Date.now() - 6 * 60_000).application),
    duplicate,
  ]) expect(await panel().prepare(initial, input)).toMatchObject({ drafts: [] });
  expect(await panel("lever/getmidas/5934d4a2-14d7-4056-a336-b470b60df581")
    .prepare(initial, form("ranked-once", valid.application))).toMatchObject({ drafts: [] });
  expect(f.work).not.toHaveBeenCalled();
  expect(f.profile).not.toHaveBeenCalled();
  expect(f.claimProof).not.toHaveBeenCalled();
  expect(f.claimModel).not.toHaveBeenCalled();
  expect(f.send).not.toHaveBeenCalled();
});

it("stops when owner changes right after model quota admission", async () => {
  f.claimModel.mockImplementationOnce(async () => {
    f.session.mockResolvedValue({ user: { id: secondOwner } });
    return true;
  });
  expect(await panel().prepare(initial, form("ranked-once", makeProof().application))).toMatchObject({ drafts: [] });
  expect(f.claimProof).toHaveBeenCalledTimes(1);
  expect(f.claimModel).toHaveBeenCalledTimes(1);
  expect(f.send).not.toHaveBeenCalled();
});

it("uses an exact Lever board plus posting UUID, not a similar posting on another board", async () => {
  const leverId = "5934d4a2-14d7-4056-a336-b470b60df581";
  const proof = makeProof(owner, id, Date.now, { provider: "Lever", board: "getmidas", postingId: leverId });
  expect(await panel("lever/commencis/" + leverId).prepare(initial, form("ranked-once", proof.application)))
    .toMatchObject({ drafts: [] });
  expect(f.send).not.toHaveBeenCalled();
  f.send.mockResolvedValueOnce(completion({ steps: [{ index: 0, fields: ["project"] }] }))
    .mockResolvedValueOnce(completion({ drafts: [{ index: 0, sources: ["project"] }] }));
  expect(await panel("lever/getmidas/" + leverId).prepare(initial, form("ranked-once", proof.application)))
    .toMatchObject({ drafts: [{ question, answer: memory, sources: ["project"] }] });
});
