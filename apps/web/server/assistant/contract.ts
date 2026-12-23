import type { LeverBoard } from "../leads/lever-boards";
import type { OpenAILeadIntent } from "./openai-intent";

export const ASSISTANT_MAX_TURNS = 12;
export const ASSISTANT_MAX_MESSAGE_LENGTH = 400;
export const ASSISTANT_MODE = "deterministic" as const;

export type AssistantHandoff = {
  label: string;
  href: "/account/application-preview" | "/account/application-preview/profile" | "/account/outreach" | "/account/campaigns" | `/account/leads?${string}` | `/account/application-preview/greenhouse/${string}`;
};

export type AssistantJobMatch = ({ provider: "Greenhouse"; board: "gitlab" } |
  { provider: "Lever"; board: LeverBoard }) & {
  postingId: string;
  title: string;
  company: string;
  location: string;
};

export type AssistantJobSearch = {
  matches: AssistantJobMatch[];
  partial: boolean;
};

export type AssistantReply = {
  mode: typeof ASSISTANT_MODE;
  text: string;
  suggestions: string[];
  handoff?: AssistantHandoff;
  leadInterpretation?: OpenAILeadIntent;
  jobSearch?: AssistantJobSearch;
};

export type AssistantExchange = { user: string; assistant: AssistantReply };

export type SavedAssistantConversation = {
  revision: string;
  exchanges: AssistantExchange[];
  updatedAt: string;
};
