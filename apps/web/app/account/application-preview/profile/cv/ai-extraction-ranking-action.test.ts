import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prepareCvAiReview } from "./ai-extraction-action";
import { verifyCandidateMemoryProposal } from "../../../../../server/assistant/candidate-memory-contract";

const f = vi.hoisted(() => ({ db: {}, extract: vi.fn(), disclose: vi.fn() }));
vi.mock("@/server/db/client", () => ({ db: f.db }));
vi.mock("@/server/auth/session", () => ({ getServerSession: async () => ({ user: { id: "synthetic-owner" } }) }));
vi.mock("../../../../../server/auth/config", () => ({ getAuthRuntimeConfig: () => ({ secret: "x".repeat(48), trustedOrigins: [] }) }));
vi.mock("@/server/assistant/candidate-memory-together", () => ({
  candidateMemoryExtractionDisclosure: f.disclose, extractCandidateMemoryWithTogether: f.extract,
}));

const empty = { status: "idle" as const, message: "", records: [] };
function form(...targets: string[]) {
  const data = new FormData();
  data.set("decision", "share-selected-text-once");
  data.set("excerpt", "Used PostgreSQL for story fixtures.");
  for (const target of targets) data.append("rankingContext", target);
  return data;
}
beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("KARERA_JOB_RANKING", "1");
  vi.stubEnv("KARERA_APPLICATION_AGENT", "together");
  vi.stubEnv("KARERA_ASSISTANT_TOGETHER_API_KEY", "synthetic-not-a-key");
  f.disclose.mockImplementation(({ documentRevision }) => ({ documentRevision, sourceDigest: "fixture" }));
  f.extract.mockImplementation(async ({ source }) => {
    const proposal = { schemaVersion: 1, documentRevision: source.documentRevision, records: [{
      kind: "skill", name: { value: "PostgreSQL", evidence: { blockId: "selected-excerpt", quote: "PostgreSQL" } },
    }] };
    const verified = verifyCandidateMemoryProposal(source, proposal);
    if (!verified.ok) throw new Error(verified.reason);
    return { status: "ready", proposal, verified: verified.value };
  });
});
afterEach(() => vi.unstubAllEnvs());

it("mints an opaque proposal only on the opted-in chat path, never marks it approved", async () => {
  for (const other of [form(), form("profile"), form("chat", "chat")]) {
    expect(await prepareCvAiReview(empty, other)).not.toHaveProperty("rankingProposal");
  }
  const chat = await prepareCvAiReview(empty, form("chat"));
  expect(chat.rankingOptions).toEqual([{ recordId: chat.records[0].recordId, field: "name" }]);
  expect(chat.rankingProposal).toEqual(expect.any(String));
  expect(chat.rankingProposal).not.toContain("PostgreSQL");
  expect(chat).not.toHaveProperty("approvalCapability");
  vi.stubEnv("VERCEL_ENV", "production");
  expect(await prepareCvAiReview(empty, form("chat"))).not.toHaveProperty("rankingProposal");
});
