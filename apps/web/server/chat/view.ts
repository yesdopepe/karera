import type { Reason as ApplicationReason } from "../applications/record";
import type { ApplicationStatus } from "../applications/store";
import type { Answer } from "../preferences/evidence";
import type { DraftStanding } from "../research/research";

/** What the chat page draws. Types and plain values only, so nothing else reaches the browser with it. */
export const maxMessageLength = 4_000;
export const maxTitleLength = 80;
export const chatMissing = "This chat no longer exists.";

export type TurnStatus = "running" | "waiting" | "done" | "failed" | "stopped";
export type StepStatus = "running" | "done" | "failed";

/** Why a turn has no complete answer. Each one has its own sentence in the chat. */
export const turnProblems = ["not_configured", "limit_reached", "unavailable", "too_long", "too_many_steps", "interrupted", "setup", "unexpected"] as const;
export type TurnProblem = typeof turnProblems[number];

export type Source = { label: string; url: string };
export type ChatJob = {
  id: string; title: string; company: string; location: string | null; facts: string; reason: string | null; closed: boolean;
  /** The same job is posted for several places. Each posting has a form of its own. */
  places?: { id: string; location: string }[];
};
export type Choice = { id: string; label: string };
export type ActivityItem = { id: string; at: string; text: string; href: string | null; left: boolean };
export type AttentionItem = { kind: "application" | "campaign"; id: string; title: string; detail: string };

/** A result drawn in the chat. Records are named by id only and drawn from their current state. */
export type Card =
  | { type: "jobs"; jobs: ChatJob[]; total: number; href: string }
  | { type: "question"; questionId: string; text: string; why: string; choices: (Choice & { answer: Answer })[]; chosen: string | null }
  | { type: "application"; id: string }
  | { type: "research"; id: string }
  | { type: "campaign"; id: string }
  /** A website the assistant knows but the person did not name. Only their click opens it. */
  | { type: "site"; host: string }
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
  facts: { text: string; url: string }[]; factCount: number; pages: number; contacts: number;
  /** The best matches for the role. Addresses go to the person's browser only, never to the model. */
  people: ResearchPerson[]; canFindContacts: boolean;
  /** Newest first. */
  drafts: { id: string; subject: string; body: string; contact: ResearchPerson; campaignId: string | null; standing: DraftStanding;
    /** Added below the text when it is sent. Empty when the text has it. */
    optOut: string;
    /** Pages of the company that the text relies on, and how many sentences had no source. */
    sources: string[]; removed: number }[];
};
export type ResearchPerson = { id: string; name: string; title: string | null; email: string; verification: "unverified" | "verified" | "risky" | "invalid"; verifiedBy: string | null; blocked: boolean;
  /** The newest campaign email to this person. */
  written: { campaignId: string; standing: Exclude<DraftStanding, "draft"> } | null };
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
  /** Replaces the whole text: after a restart, or when a sentence was not true. */
  | { type: "reply"; text: string }
  /** `records` holds what the step's card points at, because the card can appear long before the answer is finished. */
  | { type: "step"; step: ChatStep; records?: ChatRecords }
  | { type: "finished"; turn: ChatTurn; records: ChatRecords }
  /** Someone else is already writing this answer, in another tab. */
  | { type: "busy" };
