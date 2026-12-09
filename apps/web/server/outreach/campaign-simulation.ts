import { z } from "zod";
import type { CampaignView } from "./campaign";

const DAY_MS = 86_400_000;
const recipientId = z.enum(["sample-1", "sample-2", "sample-3"]);
export const simulationSignalSchema = z.object({
  eventId: z.uuid(),
  receiptId: z.uuid(),
  recipientId,
  kind: z.enum(["reply", "bounce"]),
}).strict();

export const storedSimulationSignals = z.array(simulationSignalSchema.extend({ recordedAt: z.iso.datetime() })).max(3)
  .refine((signals) => new Set(signals.map(({ eventId }) => eventId)).size === signals.length &&
    new Set(signals.map(({ recipientId }) => recipientId)).size === signals.length);
export type SimulationSignal = z.infer<typeof simulationSignalSchema>;
export type RecordedSignal = z.infer<typeof storedSimulationSignals>[number];

type ApprovedReview = Extract<CampaignView, { status: "approved" }>;

/** An inert plan, not jobs. No inbox, address, dispatch claim, or queue is involved. */
export function campaignSimulation(review: ApprovedReview, signals: readonly RecordedSignal[]) {
  const receiptTime = Date.parse(review.receipt.recordedAt);
  return {
    kind: "campaign-dry-run-simulation" as const,
    receiptId: review.receipt.id,
    emailsSent: 0 as const,
    scheduledJobs: 0 as const,
    followUps: review.preview.drafts.flatMap(({ id }) => {
      const terminal = signals.find((signal) => signal.recipientId === id);
      return review.preview.followUps.map(({ daysAfterInitial }) => ({
        recipientId: id,
        daysAfterInitial,
        wouldBeDueAt: new Date(receiptTime + daysAfterInitial * DAY_MS).toISOString(),
        status: terminal ? "would-cancel" as const : "hypothetical" as const,
        ...(terminal ? { reason: terminal.kind, recordedAt: terminal.recordedAt } : {}),
      }));
    }),
  };
}
