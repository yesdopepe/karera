import { randomUUID } from "node:crypto";
import { Annotation, Command, END, START, StateGraph, interrupt, type BaseCheckpointSaver } from "@langchain/langgraph";
import { z } from "zod";

import { hashPayload } from "../../security/payload-hash";

const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const intentSchema = z.object({
  action: z.enum(["application", "outreach"]),
  // IDs and hashes refer to an immutable review in the caller's owner-scoped
  // store. Never copy the draft, addresses, profile or form data into a checkpoint.
  reviewId: z.uuid(),
  revision: z.number().int().positive(),
  payloadHash: digest,
  expiresAt: z.iso.datetime(),
}).strict();

const decisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  expectedProposalHash: digest,
  expectedPayloadHash: digest,
}).strict();

type Intent = z.infer<typeof intentSchema>;
type Proposal = Intent & { proposalHash: string };
type Decision = z.infer<typeof decisionSchema>;
type DryRunOutcome = {
  kind: "dry-run";
  decision: Decision["decision"];
  proposalHash: string;
  actionsExecuted: 0;
};
type View =
  | { state: "pending"; approvalId: string; proposal: Proposal }
  | { state: "resolved"; approvalId: string; result: DryRunOutcome };

const State = Annotation.Root({
  proposal: Annotation<Proposal>(),
  result: Annotation<DryRunOutcome>(),
});

export class DryRunApprovalConflict extends Error {
  constructor() { super("This dry-run approval expired, changed, or was already decided."); }
}

function assertMatches(proposal: Proposal, decision: Decision, now: Date) {
  const { proposalHash, ...intent } = proposal;
  if (decision.expectedProposalHash !== proposalHash || decision.expectedPayloadHash !== intent.payloadHash ||
      hashPayload(intent) !== proposalHash || !Number.isFinite(now.getTime()) || Date.parse(intent.expiresAt) <= now.getTime()) {
    throw new DryRunApprovalConflict();
  }
}

/**
 * Internal approval rehearsal. Not mapped to a route or an execution tool.
 * Before wiring, the caller must supply the existing durable owner/run row
 * lock (held across check and resume), an authenticated session owner, and the
 * authoritative versioned review hash. A result is never dispatch permission.
 */
export function createDryRunApprovalBoundary(deps: {
  checkpointer: BaseCheckpointSaver;
  withOwnedLock: <T>(ownerId: string, approvalId: string, work: (loadCurrentReview: () => Promise<Intent | null>) => Promise<T>) => Promise<T>;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  const graph = new StateGraph(State)
    .addNode("await_decision", (state) => {
      // The node replays on resume. Nothing runs before interrupt().
      const decision = decisionSchema.parse(interrupt({ kind: "dry-run-approval", proposal: state.proposal }));
      assertMatches(state.proposal, decision, now());
      return { result: { kind: "dry-run" as const, decision: decision.decision,
        proposalHash: state.proposal.proposalHash, actionsExecuted: 0 as const } };
    }).addEdge(START, "await_decision").addEdge("await_decision", END)
    .compile({ checkpointer: deps.checkpointer });

  const config = (ownerId: string, approvalId: string) => ({
    configurable: { thread_id: hashPayload(["dry-run-approval/v1", z.string().min(1).max(300).parse(ownerId), z.uuid().parse(approvalId)]) },
    durability: "sync" as const,
  });

  async function get(ownerId: string, approvalId: string): Promise<View | null> {
    const snapshot = await graph.getState(config(ownerId, approvalId));
    if (snapshot.values.result) return { state: "resolved", approvalId, result: snapshot.values.result };
    // An initialized checkpoint is not necessarily a pending interrupt (a
    // crashed or failed node need not be reported as awaiting human input).
    const waiting = snapshot.tasks.some((task) => task.interrupts.some((entry) =>
      entry.value && typeof entry.value === "object" && "kind" in entry.value && entry.value.kind === "dry-run-approval"));
    if (waiting && snapshot.values.proposal) return { state: "pending", approvalId, proposal: snapshot.values.proposal };
    return null;
  }

  return {
    get,
    async start(ownerId: string, input: Intent): Promise<View> {
      const intent = intentSchema.parse(input);
      const createdAt = now().getTime();
      if (!Number.isFinite(createdAt) || Date.parse(intent.expiresAt) <= createdAt) throw new DryRunApprovalConflict();
      const approvalId = randomUUID();
      await graph.invoke({ proposal: { ...intent, proposalHash: hashPayload(intent) } }, config(ownerId, approvalId));
      const view = await get(ownerId, approvalId);
      if (!view || view.state !== "pending") throw new Error("Could not prepare dry-run approval");
      return view;
    },
    async decide(ownerId: string, approvalId: string, input: Decision): Promise<View> {
      const decision = decisionSchema.parse(input);
      return deps.withOwnedLock(ownerId, approvalId, async (loadCurrentReview) => {
        const previous = await get(ownerId, approvalId);
        if (!previous || previous.state !== "pending") throw new DryRunApprovalConflict();
        const currentReview = await loadCurrentReview();
        if (!currentReview || hashPayload(intentSchema.parse(currentReview)) !== previous.proposal.proposalHash) {
          throw new DryRunApprovalConflict();
        }
        assertMatches(previous.proposal, decision, now());
        await graph.invoke(new Command({ resume: decision }), config(ownerId, approvalId));
        const view = await get(ownerId, approvalId);
        if (!view || view.state !== "resolved") throw new DryRunApprovalConflict();
        return view;
      });
    },
  };
}
