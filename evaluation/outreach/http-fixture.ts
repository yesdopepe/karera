import assert from "node:assert/strict";
import { isDeepStrictEqual as equal } from "node:util";
import type { ResearchView } from "../../apps/web/server/outreach/research-store";
import { exportFixturePilotObservation } from "../../apps/web/server/outreach/test-fixtures/app-observation";
import { hashPayload } from "../../apps/web/server/security/payload-hash";
import type { PilotView } from "../../apps/web/server/trpc/routers/outreach";

type Fixture = {
  sources: ResearchView;
  draft: PilotView;
  revision: PilotView;
  first: PilotView;
  retry: PilotView;
  savedReceipts: number;
  auditEntries: number;
};

// Only the signed-in HTTP smoke supplies these values. Never expose raw views in
// a snapshot diff: compare in memory, then project stable, non-personal fields.
export function summarizeHttpFixture({
  sources, draft, revision, first, retry, savedReceipts, auditEntries,
}: Fixture) {
  const initial = { claim: "documented-api", tone: "concise" } as const;
  const edited = { ...initial, tone: "warm" } as const;
  const capture = exportFixturePilotObservation(initial, sources);
  assert.ok(sources.state === "available" && capture.run.observation.status === "draft",
    "Expected independently pinned ikas research and concise copy");
  assert.ok(sources.channel?.kind === "careers-page" && sources.channel.email === null &&
    sources.channel.canSend === false, "Fixture channel must be browse-only");

  const { snapshotId, hash, capturedAt, chunks, url } = sources.evidence;
  const recipient = "outreach-pilot@example.com";
  assert.ok(equal(draft.review.draft, { ...sources.draft, recipient }), "Initial review differs from research");
  assert.ok(draft.version === 1 && revision.version === 2 && draft.approvalId !== revision.approvalId,
    "Editing must replace the pending review");
  for (const [view, input] of [[draft, initial], [revision, edited]] as const) {
    assert.ok(view.status === "waiting_approval" && view.receipt === null && view.requiresResearch === false &&
      view.workflowId === draft.workflowId && hashPayload(view.review) === view.payloadHash &&
      equal(view.review.input, input), "Unexpected pending review identity or payload");
    assert.ok(view.review.evidence.url === url &&
      equal(view.review.capture, { extraction: "reviewed-fragments/v2", snapshotId, hash, capturedAt, chunks }),
      "Review no longer cites the exact source and ordered fragments");
  }
  // Check the rendered revision, not just the structured claim or a new hash.
  const replaced = exportFixturePilotObservation(edited, { ...sources, draft: revision.review.draft });
  assert.ok(revision.review.draft.recipient === recipient && equal(replaced, capture),
    "Edited copy or its evidence does not match the independent review");

  const receipt = first.receipt;
  assert.ok(receipt?.kind === "dry-run" && receipt.id === revision.approvalId && receipt.emailsSent === 0 &&
    equal(first, { ...revision, status: "completed", receipt }) && equal(retry, first),
    "Approval or retry did not preserve the exact edited review and receipt");
  assert.ok(savedReceipts === 1 && auditEntries === 1, "Expected one persisted dry-run receipt and audit entry");

  return {
    schema: "karera-q2-http-fixture/v1",
    scope: "Signed-in loopback regression only. Synthetic sources and scripted owner decisions. Not Q2 results.",
    cohort: capture.cohort,
    caseId: capture.run.observation.id,
    excerptSha256: hash,
    citedFragments: chunks.length,
    channelEvidence: capture.channelEvidence,
    reviewVersions: [draft.version, revision.version],
    receipt: { kind: receipt.kind, emailsSent: receipt.emailsSent, savedReceipts, auditEntries },
    measuredOutcomes: {
      companyClaimSupport: null,
      browseOnlyHandoffHits: null,
      verifiedContactHits: null,
      realFirstSendDeduplication: null,
      replyOrBounceStopLatency: null,
    },
  };
}
