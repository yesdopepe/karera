import { z } from "zod";

import { bodySchema, subjectSchema } from "../mail/rules";

/** Shared by the server and the campaign pages. Keep it free of server imports. */
export const campaignApprovalAction = "outreach.campaign.v1";
export const maxFollowUps = 3;
export const maxDailyLimit = 50;
export const maxRecipients = 50;

export const optOutLine = "If you would rather not hear from me, reply \"no thanks\" and I will not write to you again.";

const followUpStep = z.object({
  delayDays: z.number().int().min(1, "Wait at least one day.").max(30, "Wait at most 30 days."),
  body: bodySchema,
}).strict();
export type FollowUpStep = z.infer<typeof followUpStep>;

export const defaultFollowUp: FollowUpStep = {
  delayDays: 5,
  body: "Hello,\n\nI wrote to you a few days ago and wanted to check whether my email reached you. If someone else is the right person to ask, a name would help me a lot.",
};

export const followUpConfigSchema = z.object({
  steps: z.array(followUpStep).min(1).max(maxFollowUps),
  startAt: z.iso.datetime().nullable().default(null),
}).strict();
export type FollowUpConfig = z.infer<typeof followUpConfigSchema>;

/** A draft written by the research step has no settings yet, so it starts with one follow-up. */
export function readFollowUpConfig(value: unknown): FollowUpConfig {
  const parsed = followUpConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : { steps: [defaultFollowUp], startAt: null };
}

export const campaignIdInput = z.object({ campaignId: z.uuid() }).strict();
export const campaignSettingsInput = campaignIdInput.extend({
  name: z.string().trim().min(1, "Name the campaign.").max(120),
  dailyLimit: z.number().int().min(1).max(maxDailyLimit),
  followUpEnabled: z.boolean(),
  steps: followUpConfigSchema.shape.steps,
  startAt: followUpConfigSchema.shape.startAt,
}).strict();
export const draftEmailInput = campaignIdInput.extend({ messageId: z.uuid(), subject: subjectSchema, body: bodySchema }).strict();
export const approveInput = campaignIdInput.extend({ expectedHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

export const messageStopReasons = [
  "reply", "bounce", "opted_out", "suppressed", "not_verified", "recipient_changed", "not_allowed", "already_contacted",
  "invalid_address", "earlier_not_sent", "earlier_unconfirmed", "conversation_missing", "user", "campaign_stopped", "workflow_cancelled",
] as const;
export type MessageStopReason = typeof messageStopReasons[number];

export const campaignStopReasons = [
  "user", "gmail_reconnect", "gmail_disconnected", "gmail_changed", "gmail_permission", "gmail_refused",
  "approval_changed", "approval_expired", "workflow_cancelled",
] as const;
export type CampaignStopReason = typeof campaignStopReasons[number];

/** Why a recipient cannot be emailed right now. Shown before approval and rechecked before every send. */
export const recipientBlockers = ["not_verified", "recipient_changed", "suppressed", "already_contacted", "not_allowed", "own_address", "invalid_address"] as const;
export type RecipientBlocker = typeof recipientBlockers[number];
