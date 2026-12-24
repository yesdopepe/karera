import { z } from "zod";

import type { ApplicationStatus } from "../applications/store";
import type { Reason as ApplicationReason } from "../applications/record";
import { answerSchema } from "../preferences/evidence";

/** Shared by the server and the chat page. Keep it free of server code: types only, plus Zod. */
export const maxMessageLength = 4_000;
export const maxTitleLength = 80;

export const conversationId = z.uuid();
export const sendInput = z.object({
  conversationId, turnId: z.uuid(), message: z.string().trim().min(1).max(maxMessageLength),
}).strict();
/** Continues a turn that stopped for the person or whose server went away. It carries no decision. */
export const continueInput = z.object({ conversationId, turnId: z.uuid(), resume: z.literal(true) }).strict();
export const streamInput = z.union([sendInput, continueInput]);
/** A button in the chat. It runs one fixed action without the model. */
export const actionInput = z.object({
  conversationId, turnId: z.uuid(),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("answer_question"), stepId: z.uuid(), questionId: z.string().min(1).max(200), answer: answerSchema }).strict(),
    z.object({ type: z.literal("next_question") }).strict(),
    z.object({ type: z.literal("prepare_application"), jobId: z.uuid() }).strict(),
    z.object({ type: z.literal("research_company"), jobId: z.uuid() }).strict(),
    z.object({ type: z.literal("show_status") }).strict(),
  ]),
}).strict();
export type ChatAction = z.infer<typeof actionInput>["action"];

export type TurnStatus = "running" | "waiting" | "done" | "failed" | "stopped";
export type StepStatus = "running" | "done" | "failed";

/** Why a turn has no complete answer. Each one has its own sentence in the chat. */
export const turnProblems = ["not_configured", "limit_reached", "unavailable", "too_long", "too_many_steps", "interrupted", "setup", "unexpected"] as const;
export type TurnProblem = typeof turnProblems[number];

export type Source = { label: string; url: string };
export type ChatJob = {
  id: string; title: string; company: string; location: string | null; facts: string; reason: string | null; closed: boolean;
};
export type Choice = { id: string; label: string };
export type ActivityItem = { id: string; at: string; text: string; href: string | null; left: boolean };
export type AttentionItem = { kind: "application" | "campaign"; id: string; title: string; detail: string };

/** A result drawn in the chat. Records are named by id only and drawn from their current state. */
export type Card =
  | { type: "jobs"; jobs: ChatJob[]; total: number; href: string }
  | { type: "question"; questionId: string; text: string; why: string; choices: (Choice & { answer: z.infer<typeof answerSchema> })[]; chosen: string | null }
  | { type: "application"; id: string }
  | { type: "research"; id: string }
  | { type: "campaign"; id: string }
  | { type: "attention"; items: AttentionItem[] }
  | { type: "activity"; items: ActivityItem[] };

export type ChatStep = {
  id: string; tool: string; status: StepStatus; label: string; detail: string[]; sources: Source[]; card: Card | null;
};
export type ChatWait = { kind: "application" | "campaign"; recordId: string; status: "waiting" | "approved" | "declined" | "expired" | "gone" };
export type ChatTurn = {
  id: string; message: string; reply: string; status: TurnStatus; problem: TurnProblem | null; steps: ChatStep[]; wait: ChatWait | null;
  /** The person decided, or the server stopped halfway. Opening the stream again finishes the turn. */
  resumable: boolean; createdAt: string;
};

export type ApplicationRecord = {
  id: string; company: string; title: string; status: ApplicationStatus; reason: ApplicationReason | null; missing: number; provider: "greenhouse" | "lever";
};
export type CampaignRecord = {
  id: string; name: string; status: "draft" | "waiting_approval" | "active" | "paused" | "completed" | "cancelled" | "failed"; stopReason: string | null;
  people: number; followUps: number; sent: number; waiting: number; unknown: number; replied: number; bounced: number; firstRecipient: string | null;
  replies: { name: string; at: string }[];
};
export type ResearchRecord = {
  id: string; company: string; website: string; roleTitle: string | null; status: "queued" | "reading" | "ready" | "failed"; problem: string | null;
  facts: { text: string; url: string }[]; factCount: number; pages: number; contacts: number; drafts: { id: string; subject: string; contact: string; campaignId: string | null }[];
};
export type ChatRecords = {
  applications: Record<string, ApplicationRecord>; campaigns: Record<string, CampaignRecord>; research: Record<string, ResearchRecord>;
};

export type ChatSummary = { id: string; title: string; updatedAt: string; needsYou: boolean };
export type ConversationView = {
  id: string; title: string; turns: ChatTurn[]; records: ChatRecords;
  /** Older messages exist before the first one here. */
  olderBefore: number | null;
};
export type ConversationList = { chats: ChatSummary[]; nextCursor: string | null };
/** Which parts of the menu have something waiting for the person. */
export type Attention = { applications: number; campaigns: number };

/** One line of the answer stream. */
export type StreamEvent =
  | { type: "started"; conversationId: string; title: string; turn: ChatTurn }
  | { type: "text"; delta: string }
  | { type: "step"; step: ChatStep }
  | { type: "finished"; turn: ChatTurn; records: ChatRecords }
  /** Someone else is already writing this answer, in another tab. */
  | { type: "busy" };
