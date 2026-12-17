import type * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContextualReview } from "./contextual-review";
import type { ContextualPanel } from "./contextual-panel";

const f = vi.hoisted(() => ({
  db: Object.freeze({ fixture: true }),
  session: vi.fn(),
  work: vi.fn(),
  details: vi.fn(),
  claim: vi.fn(),
  send: vi.fn<typeof fetch>(),
}));
vi.mock("@/server/auth/session", () => ({ getServerSession: f.session }));
vi.mock("@/server/db/client", () => ({ db: f.db }));
vi.mock("@/server/assistant/together-budget", () => ({ claimTogetherAttempt: f.claim }));
vi.mock("@/server/assistant/application-agent", () => import("../../../server/assistant/application-agent"));
vi.mock("./profile/persistence", () => ({ getApprovedApplicationContact: f.details }));
vi.mock("./profile/cv/persistence", () => ({ getApprovedCvFacts: f.work }));
vi.mock("./contextual-panel", () => ({ ContextualPanel: () => null }));

const owner = "fixture-owner";
const project = "Built a dashboard for community garden scheduling.";
const question = "Describe a project you built.";
const sensitive = "Do you require visa sponsorship for this role?";
const work = { approvedAt: "2026-12-17T00:00:00Z", facts: { project, skills: "TypeScript" } };
const plan = { steps: [{ index: 0, fields: ["project"] }] };
const selection = { drafts: [{ index: 0, sources: ["project"] }] };
const initial = { message: "", drafts: [] };
const unavailable = { message: "Drafts unavailable. Your existing answers are unchanged.", drafts: [] };

function form(consent?: string) {
  const data = new FormData();
  if (consent) data.set("share", consent);
  data.set("ownerId", "fixture-peer");
  data.set("project", "Forged client fact");
  return data;
}
function completion(content: unknown) {
  return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] });
}
function panel() {
  const element = ContextualReview({ ownerId: owner, labels: [question, sensitive] });
  if (!element) throw new Error("Expected an eligible draft panel");
  return element.props as React.ComponentProps<typeof ContextualPanel>;
}
function modelInput(index: number) {
  const body = f.send.mock.calls[index]?.[1]?.body;
  if (typeof body !== "string") throw new Error("Expected a JSON request");
  const request = JSON.parse(body) as { messages: Array<{ role: string; content: string }> };
  const user = request.messages.find(message => message.role === "user");
  if (!user) throw new Error("Expected a model input message");
  return JSON.parse(user.content) as unknown;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", f.send);
  vi.stubEnv("KARERA_APPLICATION_AGENT", "together");
  vi.stubEnv("KARERA_ASSISTANT_TOGETHER_API_KEY", "fixture-only");
  f.session.mockResolvedValue({ user: { id: owner } });
  f.work.mockResolvedValue(work);
  f.details.mockResolvedValue({ contact: { email: "fixture@example.invalid" } });
  f.claim.mockResolvedValue(true);
  f.send.mockRejectedValue(new Error("Unexpected model call"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("requires per-request consent and server ownership before reading facts", async () => {
  const { prepare } = panel();
  expect(await prepare(initial, form())).toEqual(unavailable);
  expect(await prepare(initial, form("always"))).toEqual(unavailable);
  expect(f.session).not.toHaveBeenCalled();
  f.session.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: { id: "fixture-peer" } });
  expect(await prepare(initial, form("once"))).toEqual(unavailable);
  expect(await prepare(initial, form("once"))).toEqual(unavailable);
  expect(f.work).not.toHaveBeenCalled();
  expect(f.details).not.toHaveBeenCalled();
  expect(f.claim).not.toHaveBeenCalled();
  expect(f.send).not.toHaveBeenCalled();
});

it("uses the real planner and sends only the requested approved evidence", async () => {
  f.send.mockResolvedValueOnce(completion(plan)).mockResolvedValueOnce(completion(selection));
  const { questions, prepare } = panel();
  expect(questions).toEqual([question]);
  expect(await prepare(initial, form("once"))).toMatchObject({
    drafts: [{ question, answer: project, sources: ["project"] }],
  });
  expect(f.send).toHaveBeenCalledTimes(2);
  expect(f.claim.mock.calls).toEqual([[f.db, owner], [f.db, owner]]);
  expect(modelInput(0)).toEqual({ questions: [question], available: ["skills", "project"] });
  expect(modelInput(1)).toEqual({ retrieved: [{ index: 0, question, evidence: { project } }] });
  expect(f.work.mock.calls.every(args => args[0] === owner)).toBe(true);
  expect(f.details.mock.calls.every(args => args[0] === owner)).toBe(true);
});

it("skips unsupported questions and makes no model call without approved facts", async () => {
  expect(ContextualReview({ ownerId: owner, labels: [sensitive] })).toBeNull();
  f.work.mockResolvedValue(null);
  expect(await panel().prepare(initial, form("once"))).toMatchObject({
    drafts: [], clarificationAvailable: true, message: expect.stringContaining("Approve work or education facts"),
  });
  expect(f.claim).not.toHaveBeenCalled();
  expect(f.send).not.toHaveBeenCalled();
});

it("stops before the second call if approved facts were withdrawn", async () => {
  f.work.mockResolvedValueOnce(work).mockResolvedValueOnce(work).mockResolvedValueOnce(work).mockResolvedValueOnce(null);
  f.send.mockResolvedValueOnce(completion(plan));
  expect(await panel().prepare(initial, form("once"))).toEqual(unavailable);
  expect(f.claim).toHaveBeenCalledTimes(1);
  expect(f.send).toHaveBeenCalledTimes(1);
});

it("discards returned drafts when the approved facts change during the second call", async () => {
  f.work.mockResolvedValueOnce(work).mockResolvedValueOnce(work).mockResolvedValueOnce(work).mockResolvedValueOnce(work).mockResolvedValueOnce(work).mockResolvedValueOnce(null);
  f.send.mockResolvedValueOnce(completion(plan)).mockResolvedValueOnce(completion(selection));
  expect(await panel().prepare(initial, form("once"))).toEqual(unavailable);
  expect(f.send).toHaveBeenCalledTimes(2);
});

it("reports provider failure without drafts or a second attempt", async () => {
  f.send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect(await panel().prepare(initial, form("once"))).toEqual(unavailable);
  expect(f.claim).toHaveBeenCalledTimes(1);
  expect(f.send).toHaveBeenCalledTimes(1);
});


it("withholds evidence when approval changes during quota admission", async () => {
  f.claim.mockResolvedValueOnce(true).mockImplementationOnce(async () => {
    f.work.mockResolvedValue({ ...work, approvedAt: "2026-12-17T01:00:00Z" });
    return true;
  });
  f.send.mockResolvedValueOnce(completion(plan));
  expect(await panel().prepare(initial, form("once"))).toEqual(unavailable);
  expect(f.claim).toHaveBeenCalledTimes(2);
  expect(f.send).toHaveBeenCalledTimes(1);
});

it("asks only after a valid no-evidence response, not a provider failure", async () => {
  f.send.mockResolvedValueOnce(completion(plan)).mockResolvedValueOnce(completion({ drafts: [] }));
  expect(await panel().prepare(initial, form("once"))).toMatchObject({ drafts: [], clarificationAvailable: true });
});
