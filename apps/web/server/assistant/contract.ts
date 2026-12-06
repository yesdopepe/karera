import type { OpenAILeadIntent } from "./openai-intent";

export const ASSISTANT_MAX_TURNS = 12;
export const ASSISTANT_MAX_MESSAGE_LENGTH = 400;
export const ASSISTANT_MODE = "deterministic" as const;

export type AssistantHandoff = {
  label: string;
  href: "/account/application-preview" | "/account/application-preview/profile" | "/account/outreach" | "/account/outreach/campaign" | `/account/leads?${string}` | `/account/application-preview/greenhouse/${string}`;
};

export type AssistantReply = {
  mode: typeof ASSISTANT_MODE;
  text: string;
  suggestions: string[];
  handoff?: AssistantHandoff;
  leadInterpretation?: OpenAILeadIntent;
};

export type AssistantExchange = { user: string; assistant: AssistantReply };

export type SavedAssistantConversation = {
  revision: string;
  exchanges: AssistantExchange[];
  updatedAt: string;
};
