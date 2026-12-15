import { makePilotReview } from "../../apps/web/server/outreach/pilot";
import { reviewedTopic, type ResearchInput } from "../../apps/web/server/outreach/research";
import type { ResearchView } from "../../apps/web/server/outreach/research-store";

const caseIds = {
  "documented-api": "ikas-platform-engineering",
  "documented-theme": "ikas-storefront-engineering",
  "hiring-claim": "ikas-unsupported-hiring-control",
} as const;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;

type CaptureChunk = { id: string; ordinal: number; text: string; hash: string };
type FixtureRun = {
  observation: { id: (typeof caseIds)[keyof typeof caseIds]; status: "unavailable" } |
    { id: (typeof caseIds)[keyof typeof caseIds]; status: "draft"; claims: { text: string; evidenceIds: string[] }[] };
  captures: { snapshotId: string; url: string; hash: string; chunks: CaptureChunk[] }[];
  channels: [];
};

/** Serialize only the exact public facts known to the ikas pilot; no app route or database read. */
export function exportFixturePilotObservation(input: ResearchInput, view: ResearchView) {
  const id = caseIds[input.claim];
  const wrap = (run: FixtureRun, channelEvidence: "missing" | "legacy-incomplete", reason?: string) => ({
    schema: "karera-q2-app-capture/v1",
    acquisition: "synthetic-transport",
    cohort: "ikas-pilot-only",
    channelEvidence,
    ...(reason ? { reason } : {}),
    run,
  } as const);
  const unavailable = (reason: string) =>
    wrap({ observation: { id, status: "unavailable" }, captures: [], channels: [] }, "missing", reason);

  // The production pilot's unsupported status carries no pinned negative-control
  // snapshot. It must not count as a verified abstention in the broader Q2 scorer.
  if (view.state !== "available") return unavailable(view.state === "unsupported"
    ? "unsupported-without-reviewed-capture" : "app-unavailable");
  const topic = reviewedTopic(input.claim);
  const pilot = makePilotReview(input);
  const { evidence, draft } = view;
  if (!topic || !pilot || view.canSend !== false || evidence.url !== topic.url || evidence.hash !== topic.hash ||
      !uuid.test(evidence.snapshotId) || evidence.chunks.length !== topic.chunks.length ||
      evidence.chunks.some(({ id, text, hash, ordinal }, i) =>
        !uuid.test(id) || ordinal !== i || text !== topic.chunks[i].text || hash !== topic.chunks[i].hash)) {
    return unavailable("unreviewed-evidence");
  }
  const chunkIds = evidence.chunks.map((chunk) => chunk.id);
  if (new Set([evidence.snapshotId, ...chunkIds]).size !== chunkIds.length + 1) {
    return unavailable("ambiguous-evidence-ids");
  }
  if (draft.claims.length !== pilot.draft.claims.length ||
      draft.claims.some(({ text, kind, evidenceIds, portfolioRecordIds }, i) =>
        text !== pilot.draft.claims[i].text || kind !== "company" ||
        portfolioRecordIds.length !== 0 || evidenceIds.length !== chunkIds.length ||
        evidenceIds.some((id, j) => id !== chunkIds[j]))) return unavailable("unreviewed-claim");

  // Deliberately project fields instead of spreading app objects. Title, body,
  // addresses, portfolio data, ambient metadata and receipts never leave the app.
  return wrap({
    observation: { id, status: "draft", claims: draft.claims.map(({ text, evidenceIds }) => ({
      text, evidenceIds: [...evidenceIds],
    })) },
    captures: [{
      snapshotId: evidence.snapshotId, url: evidence.url, hash: evidence.hash,
      chunks: evidence.chunks.map(({ id, ordinal, text, hash }) => ({ id, ordinal, text, hash })),
    }],
    // The stored careers snapshot currently pins the destination only. Never
    // synthesize an app fragment by copying the link label out of a gold record.
    channels: [],
  }, view.channel ? "legacy-incomplete" : "missing");
}
