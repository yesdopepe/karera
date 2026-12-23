"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

import type { AssistantExchange } from "@/server/assistant/contract";

export type RememberedChat = { exchanges: AssistantExchange[]; draft: string; savedRevision: string | null };
type ChatMemory = { read: () => RememberedChat; write: (chat: RememberedChat) => void };

const emptyChat: RememberedChat = { exchanges: [], draft: "", savedRevision: null };

export function createChatMemory(): ChatMemory {
  let chat = emptyChat;
  return { read: () => chat, write: (next) => { chat = next; } };
}

const ChatMemoryContext = createContext<ChatMemory | null>(null);

/**
 * Keeps the open conversation while the person visits another page. It lives in
 * this tab's memory only: a reload or sign-out clears it, and nothing is stored.
 */
export function ChatMemoryProvider({ children }: { children: ReactNode }) {
  const [memory] = useState(createChatMemory);
  return <ChatMemoryContext.Provider value={memory}>{children}</ChatMemoryContext.Provider>;
}

export function useChatMemory(): ChatMemory {
  const [fallback] = useState(createChatMemory);
  return useContext(ChatMemoryContext) ?? fallback;
}
