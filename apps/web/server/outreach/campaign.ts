import { randomUUID } from "node:crypto";

import type { OutreachDraft } from "@karera/contracts";
import { z } from "zod";

import { hashPayload } from "../security/payload-hash";
import { makePilotReview, toneSchema, topicSchema } from "./pilot";

const DAY_MS = 86_400_000;
const demoRecipients = {
  "sample-1": "campaign-sample-1@example.com",
  "sample-2": "campaign-sample-2@example.com",
  "sample-3": "campaign-sample-3@example.com",
} as const;

const recipientId = z.enum(["sample-1", "sample-2", "sample-3"]);
export const campaignInput = z.object({
  recipients: z.array(recipientId).min(1).max(3),
  tone: toneSchema,
  topic: topicSchema.optional(),
  followUpDays: z.array(z.number().int().min(2).max(30)).max(2),
}).strict().superRefine((input, ctx) => {
  if (new Set(input.recipients).size !== input.recipients.length) {
    ctx.addIssue({ code: "custom", path: ["recipients"], message: "Choose each sample recipient once." });
  }
  if (input.followUpDays.some((day, i) => i > 0 && day <= input.followUpDays[i - 1])) {
    ctx.addIssue({ code: "custom", path: ["followUpDays"], message: "Follow-up days must strictly increase." });
  }
});

type CampaignPreview = {
  schemaVersion: "campaign-dry-run/v1";
  tone: z.infer<typeof toneSchema>;
  evidence: { id: string; url: string; label: string; summary: string };
  drafts: Array<OutreachDraft & { id: z.infer<typeof recipientId> }>;
  followUps: Array<{ daysAfterInitial: number; condition: "only-if-no-reply"; subject: string; body: string }>;
};

export function makeCampaignPreview(input: unknown): CampaignPreview {
  const parsed = campaignInput.parse(input);
  const pilot = makePilotReview({ tone: parsed.tone, claim: parsed.topic ?? "documented-api" });
  if (!pilot) throw new Error("The campaign evidence fixture is invalid.");
  const { recipient: _recipient, ...draft } = pilot.draft;
  return {
    schemaVersion: "campaign-dry-run/v1",
    tone: parsed.tone,
    evidence: pilot.evidence,
    drafts: parsed.recipients.map((id) => ({ id, ...draft, recipient: demoRecipients[id] })),
    followUps: parsed.followUpDays.map((daysAfterInitial) => ({
      daysAfterInitial,
      condition: "only-if-no-reply" as const,
      subject: "Checking in on my career inquiry",
      body: "Hello, I wanted to check in on my earlier note about engineering opportunities. A link to the official careers page would be helpful. Thank you.",
    })),
  } as const;
}

type Receipt = {
  id: string;
  kind: "campaign-dry-run";
  recordedAt: string;
  emailsSent: 0;
  scheduledJobs: 0;
  simulatedInitialMessages: number;
  hypotheticalFollowUps: number;
};

export type CampaignView = {
  id: string;
  reviewId: string;
  version: number;
  expiresAt: string;
  payloadHash: string;
  preview: CampaignPreview;
} & (
  { status: "pending" | "rejected" | "cancelled" | "expired"; receipt: null } |
  { status: "approved"; receipt: Receipt }
);

// These are trusted storage records, never JSON accepted from a browser. Create
// and transition them under one owner-scoped persistence transaction at the API.
export type CampaignRecord = { ownerId: string; review: CampaignView };

export function createCampaign(ownerId: string, input: unknown, now = new Date()): CampaignRecord {
  const preview = makeCampaignPreview(input);
  return {
    ownerId, review: {
      id: randomUUID(), reviewId: randomUUID(), version: 1, status: "pending",
      expiresAt: new Date(now.getTime() + DAY_MS).toISOString(),
      preview, payloadHash: hashPayload(preview), receipt: null,
    },
  };
}

type CampaignFailure = "NOT_FOUND" | "PRECONDITION_FAILED" | "CONFLICT";
export class CampaignError extends Error {
  constructor(public readonly code: CampaignFailure, message: string) {
    super(message);
    this.name = "CampaignError";
  }
}

export function viewCampaign(record: CampaignRecord, ownerId: string): CampaignView {
  if (record.ownerId !== ownerId) throw new CampaignError("NOT_FOUND", "Campaign not found.");
  return record.review;
}

const reviewReference = {
  reviewId: z.uuid(),
  expectedPayloadHash: z.string().regex(/^[0-9a-f]{64}$/),
};
export const campaignCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("edit"), ...reviewReference, next: campaignInput }).strict(),
  z.object({ type: z.literal("approve"), ...reviewReference }).strict(),
  z.object({ type: z.literal("reject"), ...reviewReference }).strict(),
  z.object({ type: z.literal("cancel"), ...reviewReference }).strict(),
]);

export function transitionCampaign(
  record: CampaignRecord, ownerId: string, input: unknown, now = new Date(),
): { record: CampaignRecord; changed: boolean } {
  const current = viewCampaign(record, ownerId);
  const command = campaignCommand.parse(input);
  if (
    command.reviewId !== current.reviewId || command.expectedPayloadHash !== current.payloadHash ||
    hashPayload(current.preview) !== current.payloadHash
  ) {
    throw new CampaignError("PRECONDITION_FAILED", "This review version changed. Reload before deciding.");
  }

  if (command.type === "approve" && current.status === "approved") return { record, changed: false };
  if (current.status !== "pending") throw new CampaignError("CONFLICT", "This review is no longer pending.");
  const updated = (review: CampaignView) => ({ record: { ownerId, review }, changed: true });

  // Return, instead of throw, so callers can persist expiry and commit before
  // reporting the failed precondition to clients.
  if (Date.parse(current.expiresAt) <= now.getTime()) {
    return updated({ ...current, status: "expired", receipt: null });
  }

  if (command.type === "edit") {
    const preview = makeCampaignPreview(command.next);
    return updated({
      ...current, reviewId: randomUUID(), version: current.version + 1,
      preview, payloadHash: hashPayload(preview), status: "pending", receipt: null,
    });
  }
  if (command.type === "reject" || command.type === "cancel") {
    return updated({ ...current, status: command.type === "reject" ? "rejected" : "cancelled", receipt: null });
  }

  return updated({ ...current, status: "approved", receipt: {
    id: current.reviewId,
    kind: "campaign-dry-run",
    recordedAt: now.toISOString(),
    emailsSent: 0,
    scheduledJobs: 0,
    simulatedInitialMessages: current.preview.drafts.length,
    hypotheticalFollowUps: current.preview.drafts.length * current.preview.followUps.length,
  } });
}
