import { z } from "zod";

import {
  ASSISTANT_MAX_MESSAGE_LENGTH,
  ASSISTANT_MAX_TURNS,
  ASSISTANT_MODE,
  type AssistantExchange,
  type AssistantHandoff,
} from "./contract";
import { isLeverBoard, isLeverPostingId, type LeverBoard } from "../leads/lever-boards";
import { validateLeadInterpretation } from "./openai-intent";

const maxReplyLength = 1200;
const maxSuggestionLength = 100;
const maxHandoffLength = 720;
const acceptableHandoffs = new Set([
  "/account/application-preview",
  "/account/application-preview/profile",
  "/account/outreach",
  "/account/campaigns",
]);

const retiredCampaignHandoff = "/account/outreach/campaign";

function isAllowedHandoff(value: string): value is AssistantHandoff["href"] {
  if (acceptableHandoffs.has(value) || /^\/account\/application-preview\/greenhouse\/[1-9][0-9]{0,17}$/u.test(value)) return true;
  if (!value.startsWith("/account/leads?") || value.includes("#")) return false;
  const parameters = new URLSearchParams(value.slice("/account/leads?".length));
  if (parameters.get("search") !== "1") return false;
  for (const [key, value] of parameters) {
    if (!["search", "keyword", "location"].includes(key) || parameters.getAll(key).length !== 1) return false;
    if (value.length > 80 || /[\u0000-\u001f\u007f]/u.test(value)) return false;
  }
  return true;
}

const boundedText = (max: number) => z.string().min(1).max(max).refine((value) => Boolean(value.trim()));

const displayText = (allowEmpty = false) => z.string().min(allowEmpty ? 0 : 1).max(82)
  .refine((text) => text === text.trim() && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text));
const matchDisplay = { title: displayText(), company: displayText(), location: displayText(true) };
const jobMatchSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("Greenhouse"), board: z.literal("gitlab"),
    postingId: z.string().regex(/^[1-9][0-9]{0,17}$/u).refine((id) => id === id.trim()),
    ...matchDisplay,
  }).strict(),
  z.object({
    provider: z.literal("Lever"), board: z.custom<LeverBoard>((board) => typeof board === "string" && isLeverBoard(board)),
    postingId: z.string().refine(isLeverPostingId), ...matchDisplay,
  }).strict(),
]);
const jobSearchSchema = z.object({
  matches: z.array(jobMatchSchema).min(1).max(3),
  partial: z.boolean(),
}).strict().refine(({ matches }) =>
  new Set(matches.map(({ provider, board, postingId }) => `${provider}/${board}/${postingId}`)).size === matches.length);

const exchangeSchema = z.object({
  user: boundedText(ASSISTANT_MAX_MESSAGE_LENGTH),
  assistant: z.object({
    mode: z.literal(ASSISTANT_MODE),
    text: boundedText(maxReplyLength),
    suggestions: z.array(boundedText(maxSuggestionLength)).max(6),
    handoff: z.object({
      label: boundedText(maxSuggestionLength),
      href: z.string().max(maxHandoffLength).refine((value) => value === retiredCampaignHandoff || isAllowedHandoff(value)),
    }).strict().optional(),
    leadInterpretation: z.unknown().optional(),
    jobSearch: jobSearchSchema.optional(),
  }).strict().refine((reply) => !reply.jobSearch || reply.handoff?.href.startsWith("/account/leads?") === true),
}).strict();

const revision = z.uuid();
export const saveRequestSchema = z.object({
  revision: revision.nullable(),
  exchanges: z.array(exchangeSchema).min(1).max(ASSISTANT_MAX_TURNS),
}).strict();

export const deleteRequestSchema = z.object({ revision }).strict();

export function parseSavedExchanges(value: unknown): AssistantExchange[] | null {
  const parsed = saveRequestSchema.shape.exchanges.safeParse(value);
  if (!parsed.success) return null;
  const exchanges: AssistantExchange[] = [];
  for (const exchange of parsed.data) {
    const { handoff, leadInterpretation, ...safeReply } = exchange.assistant;
    const allowed: AssistantHandoff | undefined = handoff?.href === retiredCampaignHandoff
      ? { label: "Open campaigns", href: "/account/campaigns" }
      : handoff && isAllowedHandoff(handoff.href) ? { label: handoff.label, href: handoff.href } : undefined;
    const lead = validateLeadInterpretation(exchange.user, leadInterpretation);
    exchanges.push({
      user: exchange.user,
      assistant: {
        ...safeReply,
        ...(allowed ? { handoff: allowed } : {}),
        ...(lead ? { leadInterpretation: lead } : {}),
      },
    });
  }
  return exchanges;
}
