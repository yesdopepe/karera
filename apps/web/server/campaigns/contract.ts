import { z } from "zod";

import { bodySchema, subjectSchema } from "../mail/rules";

/** Shared by the server and the campaign pages. Keep it free of server imports. */
export const campaignApprovalAction = "outreach.campaign.v1";
export const maxFollowUps = 3;
export const maxDailyLimit = 50;
export const maxRecipients = 50;

export type EmailLanguage = "en" | "tr";
const optOutLines: Record<EmailLanguage, string> = {
  en: "If you would rather not hear from me, reply \"no thanks\" and I will not write to you again.",
  tr: "Benden e-posta almak istemezseniz \"hayır, teşekkürler\" diye yanıtlamanız yeterli. Size bir daha yazmam.",
};
export const optOutLine = optOutLines.en;

const commonWords: Record<EmailLanguage, ReadonlySet<string>> = {
  en: new Set(["the", "and", "i", "you", "your", "to", "for", "with", "is", "a", "of", "in", "my", "hello", "regards", "me", "at", "yes", "write"]),
  tr: new Set(["ve", "bir", "bu", "için", "ile", "merhaba", "sayın", "olarak", "size", "sizin", "olan", "çok", "daha", "ben", "da", "de", "saygılarımla", "teşekkürler", "evet", "oku", "yaz", "yazmak", "yazar", "istiyorum", "bana", "bul"]),
};
/** Counts small words, because a Turkish name can stand in an English email. */
export function languageOf(text: string): EmailLanguage {
  return balance(text) > 0 ? "tr" : "en";
}
/** More than 0 when Turkish words lead. The ending in "Trendyol'a" is not the English word "a", and "acme.de" has no Turkish "de". */
function balance(text: string) {
  const words = text.toLowerCase().replaceAll("\u0307", "").replace(/\S+\.\p{L}{2,}\S*/gu, "").replace(/['’]\p{L}+/gu, "").match(/\p{L}+/gu) ?? [];
  const found = (language: EmailLanguage) => words.filter((word) => commonWords[language].has(word)).length;
  return found("tr") - found("en");
}
/** For short messages. They have few common words, but often a Turkish letter. Null when nothing shows the language, as in a bare name. */
export function languageHint(text: string): EmailLanguage | null {
  if (/[ığşİ]/u.test(text)) return "tr";
  const lead = balance(text);
  return lead === 0 ? null : lead > 0 ? "tr" : "en";
}
export const languageIn = (text: string): EmailLanguage => languageHint(text) ?? "en";
/** The line in the language of the email it stands under. */
export const optOutFor = (body: string) => Object.values(optOutLines).find((line) => body.includes(line)) ?? optOutLines[languageOf(body)];

const followUpStep = z.object({
  delayDays: z.number().int().min(1, "Wait at least one day.").max(30, "Wait at most 30 days."),
  body: bodySchema,
}).strict();
export type FollowUpStep = z.infer<typeof followUpStep>;

/** An English reminder after a Turkish email would look like a mistake. */
export const defaultFollowUps: Record<EmailLanguage, FollowUpStep> = {
  en: { delayDays: 5, body: "Hello,\n\nI wrote to you a few days ago and wanted to check whether my email reached you. If someone else is the right person to ask, a name would help me a lot." },
  tr: { delayDays: 5, body: "Merhaba,\n\nBirkaç gün önce size yazmıştım ve e-postamın ulaşıp ulaşmadığını sormak istedim. Bu konuda doğru kişi başka biriyse, bir isim paylaşmanız bana çok yardımcı olur." },
};
export const defaultFollowUp = defaultFollowUps.en;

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
