import { beforeEach, expect, it, vi } from "vitest";
import { verifyCandidateMemoryProposal } from "./candidate-memory-contract";
import { createRankingCapabilityCodec } from "./job-ranking-capability";
import { createRankedJobsHandler, type RankingEnv } from "./job-ranking-http";
import type { readJobRankingSources } from "./job-ranking-public";

const origin = "https://karera.example.invalid";
const endpoint = origin + "/api/assistant/ranked-jobs";
const secret = "synthetic-only-" + "x".repeat(48);
const initialTime = Date.parse("2026-12-17T00:00:00.000Z");
const documentRevision = "08eae656-376f-4f8a-9026-ab756e3a0a74";
const fullSource = "Fixture private heading. PostgreSQL and other unselected material.";
const source = { documentRevision, blocks: [{ id: "b", text: fullSource }] };
const verified = verifyCandidateMemoryProposal(source, {
  schemaVersion: 1, documentRevision, records: [{
    kind: "skill", name: { value: "PostgreSQL", evidence: { blockId: "b", quote: "PostgreSQL" } },
  }],
});
if (!verified.ok) throw new Error("Fixture could not be verified");
const candidate = verified.value;
const factId = candidate.records[0].recordId;
const postingId = "6543219874";
const posting = {
  id: "greenhouse:gitlab:" + postingId, provider: "Greenhouse" as const,
  url: "https://job-boards.greenhouse.io/gitlab/jobs/" + postingId,
  title: "Data Engineer", company: "Fixture GitLab", location: null, workplace: null,
  description: "The platform uses PostgreSQL.", sourceVersion: "d".repeat(64), observedAt: "2026-12-17T00:00:00.000Z",
};
let now = initialTime;
let owner = "fixture-owner";
const codec = createRankingCapabilityCodec(secret, () => now);
const readSources = vi.fn<typeof readJobRankingSources>();
const claimReceipt = vi.fn<(id: string, proof: { approvalId: string }) => Promise<boolean>>();
const claimModel = vi.fn<(id: string) => Promise<boolean>>();
const send = vi.fn<typeof fetch>();
const consumed = new Set<string>();
const modelResult = { schemaVersion: 1, recommendations: [{
  jobRef: "j1", reasons: [{ relationship: "related_experience", candidateRef: "c1", field: "description",
    quote: "uses PostgreSQL" }], uncertainties: ["requirements"],
}] };
const fixtureProviderToken = "synthetic-not-a-key"; // Network is intercepted in this fixture.
const deps = {
  getOwner: async () => owner || null,
  authConfig: () => ({ secret, trustedOrigins: [origin] }),
  readSources, claimReceipt, claimModel, send, clock: () => now,
  env: { VERCEL_ENV: "preview", KARERA_JOB_RANKING: "1", KARERA_APPLICATION_AGENT: "together",
    KARERA_ASSISTANT_TOGETHER_API_KEY: fixtureProviderToken } satisfies RankingEnv,
};
const handler = createRankedJobsHandler(deps);
const preferences = { role: "Data Engineer", location: "", workMode: "any" };
const approve = (proposalCapability = codec.issueProposal("fixture-owner", candidate)!.capability) =>
  ({ action: "approve", decision: "approve-exact-ranking-context", proposalCapability,
    selected: [{ recordId: factId, field: "name" }], preferences });
const rank = (approvalCapability: string) => ({ action: "rank", decision: "rank-with-approved-facts-once", approvalCapability });
function call(body: unknown, requestOrigin = origin) {
  return handler(new Request(endpoint, { method: "POST", headers: {
    "Content-Type": "application/json", "Origin": requestOrigin, "Sec-Fetch-Site": "same-origin",
  }, body: JSON.stringify(body) }));
}
async function issue() {
  const response = await call(approve());
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.status).toBe("context-approved");
  expect(result.approvalCapability).not.toContain("PostgreSQL");
  return result.approvalCapability as string;
}

beforeEach(() => {
  owner = "fixture-owner";
  now = initialTime;
  consumed.clear();
  vi.resetAllMocks();
  readSources.mockResolvedValue({ status: "found", partial: false, listings: [posting] });
  claimModel.mockResolvedValue(true);
  claimReceipt.mockImplementation(async (id, { approvalId }) => {
    const key = id + "/" + approvalId;
    if (consumed.has(key)) return false;
    consumed.add(key);
    return true;
  });
  send.mockImplementation(async () => Response.json({ choices: [{ finish_reason: "stop",
    message: { content: JSON.stringify(modelResult) } }] }));
});

it("uses the exact owner-approved values on one scoped request, then returns verifiable current posting cards", async () => {
  const proof = await issue();
  expect(send).not.toHaveBeenCalled();
  expect(readSources).not.toHaveBeenCalled();
  const response = await call(rank(proof));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({
    status: "ranked", considered: 1, partial: false, recommendations: [{
      posting: { provider: "Greenhouse", board: "gitlab", postingId },
      reasons: [{ listingQuote: "uses PostgreSQL", context: { value: "PostgreSQL" } }],
    }],
  });
  expect(readSources).toHaveBeenNthCalledWith(1, preferences);
  expect(readSources).toHaveBeenNthCalledWith(2, preferences);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0];
  expect(url).toBe("https://api.together.ai/v1/chat/completions");
  const body = JSON.parse(init?.body as string).messages[1].content;
  expect(JSON.parse(body).context.map((row: { value: string }) => row.value)).toEqual(["PostgreSQL", "Data Engineer"]);
  for (const privateValue of [owner, documentRevision, postingId, posting.url, factId, secret, fullSource, proof]) {
    expect(body).not.toContain(privateValue);
  }
  expect(await (await call(rank(proof))).json()).toEqual({ status: "approval-used" });
  expect(send).toHaveBeenCalledTimes(1);
});

it("refuses a visitor who is not signed in before reading anything", async () => {
  const proof = await issue();
  owner = "";
  for (const body of [approve(), rank(proof)]) expect((await call(body)).status).toBe(401);
  for (const step of [readSources, claimReceipt, claimModel, send]) expect(step).not.toHaveBeenCalled();
});

it("stops cross-origin, wrong-owner, forged and unconfirmed inputs before sources or quota", async () => {
  const proof = await issue();
  expect((await call(rank(proof), "https://other.example.invalid")).status).toBe(403);
  for (const body of [
    { ...rank(proof), decision: "always" },
    { ...rank(proof), selected: [{ field: "name", value: "Forged" }] },
    { ...approve(), preferences: { ...preferences, role: "" } },
    { ...approve(), selected: [{ recordId: factId, field: "role" }] },
    rank((proof[0] === "z" ? "y" : "z") + proof.slice(1)),
  ]) expect((await call(body)).ok).toBe(false);
  owner = "fixture-peer";
  expect(await (await call(rank(proof))).json()).toEqual({ status: "approval-invalid" });
  expect(claimReceipt).not.toHaveBeenCalled();
  expect(claimModel).not.toHaveBeenCalled();
  expect(readSources).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("fails closed after quota denial and expiry and when Production is targeted", async () => {
  const expired = await issue();
  now += 5 * 60_000 + 1;
  expect(await (await call(rank(expired))).json()).toEqual({ status: "approval-invalid" });
  const current = await issue();
  claimModel.mockResolvedValueOnce(false);
  expect(await (await call(rank(current))).json()).toEqual({ status: "rate-limited" });
  const production = createRankedJobsHandler({ ...deps, env: { ...deps.env, VERCEL_ENV: "production" } });
  const req = new Request(endpoint, { method: "POST", headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(rank(current)) });
  expect((await production(req)).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
  expect(readSources).not.toHaveBeenCalled();
});

it("returns partial no matches without model use and rejects a changed listing after model use", async () => {
  readSources.mockResolvedValueOnce({ status: "no-matches", partial: true });
  expect(await (await call(rank(await issue()))).json()).toEqual({ status: "no-matches", partial: true });
  expect(send).not.toHaveBeenCalled();
  readSources.mockResolvedValueOnce({ status: "found", partial: false, listings: [posting] })
    .mockResolvedValueOnce({ status: "found", partial: false, listings: [{ ...posting, sourceVersion: "e".repeat(64) }] });
  expect(await (await call(rank(await issue()))).json()).toEqual({ status: "stale-context" });
  expect(send).toHaveBeenCalledTimes(1);
});

it("does not return unverified model claims or retry them", async () => {
  send.mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "stop",
    message: { content: JSON.stringify({ ...modelResult, recommendations: [{
      ...modelResult.recommendations[0], reasons: [{ ...modelResult.recommendations[0].reasons[0], quote: "uses Kubernetes" }],
    }] }) } }] }));
  expect(await (await call(rank(await issue()))).json()).toEqual({ status: "provider-unavailable" });
  expect(send).toHaveBeenCalledTimes(1);
});
