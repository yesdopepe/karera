import { outreachDraftSchema } from "@karera/contracts";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "../db/client";
import { auditEvents, workflows } from "../db/schema";
import { hashPayload } from "../security/payload-hash";
import { toneSchema } from "./pilot";
import {
  CampaignError, createCampaign, transitionCampaign, type campaignCommand, type CampaignRecord, type CampaignView,
} from "./campaign";

import {
  campaignSimulation, simulationSignalSchema, storedSimulationSignals,
} from "./campaign-simulation";

const marker = "campaign-dry-run/v1";
const allowedStates = ["waiting_approval", "completed", "cancelled"] as const;
const draft = outreachDraftSchema.extend({
  id: z.enum(["sample-1", "sample-2", "sample-3"]),
  recipient: z.enum([
    "campaign-sample-1@example.com", "campaign-sample-2@example.com", "campaign-sample-3@example.com",
  ]),
}).strict();
const reviewSchema = z.object({
  id: z.uuid(), reviewId: z.uuid(), version: z.number().int().positive(),
  expiresAt: z.iso.datetime(), payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
  preview: z.object({
    schemaVersion: z.literal(marker),
    tone: toneSchema,
    evidence: z.object({
      id: z.uuid(), url: z.url({ protocol: /^https$/ }), label: z.string(), summary: z.string(),
    }).strict(),
    drafts: z.array(draft).min(1).max(3),
    followUps: z.array(z.object({
      daysAfterInitial: z.number().int().min(2).max(30), condition: z.literal("only-if-no-reply"),
      subject: z.string(), body: z.string(),
    }).strict()).max(2),
  }).strict(),
}).strict();
const receiptSchema = z.object({
  id: z.uuid(), kind: z.literal("campaign-dry-run"), recordedAt: z.iso.datetime(),
  emailsSent: z.literal(0), scheduledJobs: z.literal(0),
  simulatedInitialMessages: z.number().int().min(1).max(3),
  hypotheticalFollowUps: z.number().int().min(0).max(6),
}).strict();
const savedReview = z.union([
  reviewSchema.extend({ status: z.enum(["pending", "rejected", "cancelled", "expired"]), receipt: z.null() }),
  reviewSchema.extend({ status: z.literal("approved"), receipt: receiptSchema }),
]);

function extract(row: typeof workflows.$inferSelect): CampaignRecord | null {
  const value = savedReview.safeParse(row.state.campaignReview);
  if (!value.success || row.state.kind !== marker) return null;
  const review = value.data;
  if (review.id !== row.id || hashPayload(review.preview) !== review.payloadHash) return null;
  if (row.status === "cancelled" && review.status === "pending") {
    // A generic workflow cancellation holds the same row lock and leaves JSON unchanged.
    return { ownerId: row.userId, review: { ...review, status: "cancelled", receipt: null } };
  }
  const expected = workflowStatus(review);
  return expected === row.status ? { ownerId: row.userId, review } : null;
}

function workflowStatus(review: CampaignView) {
  if (review.status === "pending") return "waiting_approval";
  if (review.status === "cancelled") return "cancelled";
  return "completed";
}

function filter(ownerId: string, id?: string) {
  return and(
    eq(workflows.userId, ownerId), eq(workflows.type, "outreach"),
    inArray(workflows.status, allowedStates),
    sql`${workflows.state}->>'kind' = ${marker}`,
    id ? eq(workflows.id, id) : undefined,
  );
}

export async function readCampaign(ownerId: string, id?: string) {
  const [row] = await db.select().from(workflows).where(filter(ownerId, id))
    .orderBy(desc(workflows.createdAt), desc(workflows.id)).limit(1);
  const current = row && extract(row);
  return current ? current.review : null;
}

export async function saveNewCampaign(ownerId: string, input: unknown, requestId: string) {
  const { review } = createCampaign(ownerId, input);
  return db.transaction(async (tx) => {
    await tx.insert(workflows).values({
      id: review.id, userId: ownerId, type: "outreach", status: "waiting_approval",
      state: { kind: marker, campaignReview: review },
    });
    await tx.insert(auditEvents).values({
      userId: ownerId, workflowId: review.id, requestId,
      eventType: "outreach.campaign.prepared", outcome: "success",
      metadata: { reviewId: review.reviewId },
    });
    return review;
  });
}

export async function updateCampaign(ownerId: string, id: string, command: z.infer<typeof campaignCommand>, requestId: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(workflows).where(filter(ownerId, id)).for("update");
    const current = row && extract(row);
    if (!current) throw new CampaignError("NOT_FOUND", "Campaign not found.");
    const result = transitionCampaign(current, ownerId, command);
    const review = result.record.review;
    if (!result.changed) return review;
    await tx.update(workflows).set({
      state: { kind: marker, campaignReview: review }, status: workflowStatus(review),
      updatedAt: new Date(), version: sql`${workflows.version} + 1`,
    }).where(eq(workflows.id, id));
    const event = review.status === "pending" ? "edited" : review.status;
    await tx.insert(auditEvents).values({
      userId: ownerId, workflowId: id, requestId,
      eventType: "outreach.campaign." + event, outcome: "success",
      metadata: { reviewId: review.reviewId, ...(review.receipt && { receiptId: review.receipt.id, emailsSent: 0, scheduledJobs: 0 }) },
    });
    return review;
  });
}

// Trusted synthetic test entry point only; never route browser input, provider
// events or real addresses here. No queue or Gmail adapter is called.
export async function recordCampaignSimulationSignal(ownerId: string, id: string, input: unknown) {
  const signal = simulationSignalSchema.parse(input);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(workflows).where(filter(ownerId, id)).for("update");
    const current = row && extract(row);
    if (!current) throw new CampaignError("NOT_FOUND", "Campaign not found.");
    const { review } = current;
    if (review.status !== "approved" || review.receipt.id !== signal.receiptId ||
        !review.preview.drafts.some(({ id }) => id === signal.recipientId)) {
      throw new CampaignError("CONFLICT", "The signal has no matching approved simulation.");
    }

    const saved = storedSimulationSignals.safeParse(row.state.simulationSignals ?? []);
    if (!saved.success || saved.data.some((entry) => entry.receiptId !== review.receipt.id ||
        !review.preview.drafts.some(({ id }) => id === entry.recipientId))) {
      throw new CampaignError("CONFLICT", "The saved simulation is unavailable.");
    }
    const sameEvent = saved.data.find(({ eventId }) => eventId === signal.eventId);
    if (sameEvent && (sameEvent.recipientId !== signal.recipientId || sameEvent.kind !== signal.kind)) {
      throw new CampaignError("CONFLICT", "The synthetic event reference changed.");
    }
    if (sameEvent || saved.data.some(({ recipientId }) => recipientId === signal.recipientId) ||
        review.preview.followUps.length === 0) {
      return campaignSimulation(review, saved.data);
    }

    const now = new Date();
    const signals = [...saved.data, { ...signal, recordedAt: now.toISOString() }];
    await tx.update(workflows).set({
      state: { ...row.state, simulationSignals: signals }, updatedAt: now, version: sql`${workflows.version} + 1`,
    }).where(eq(workflows.id, id));
    await tx.insert(auditEvents).values({
      userId: ownerId, workflowId: id, eventType: "outreach.campaign.synthetic-follow-ups-cancelled",
      outcome: "simulation", metadata: { receiptId: review.receipt.id, hypotheticalFollowUpsCancelled: review.preview.followUps.length },
    });
    return campaignSimulation(review, signals);
  });
}
