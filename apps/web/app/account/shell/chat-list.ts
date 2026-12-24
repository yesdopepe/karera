import type { ChatSummary, ConversationList } from "@/server/chat/view";

const newestFirst = (a: ChatSummary, b: ChatSummary) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);

/** A fresh first page over the list on screen. Older chats that were already loaded stay. Deleted ones go. */
export function withFirstPage(shown: readonly ChatSummary[], page: ConversationList): ChatSummary[] {
  const last = page.chats.at(-1);
  // Without a next page the server has just named every chat there is.
  const older = page.nextCursor && last ? shown.filter((chat) => newestFirst(last, chat) < 0) : [];
  return withOlder(page.chats, older);
}

export function withOlder(shown: readonly ChatSummary[], older: readonly ChatSummary[]): ChatSummary[] {
  const known = new Set(shown.map(({ id }) => id));
  return [...shown, ...older.filter(({ id }) => !known.has(id))];
}

export const withStarted = (shown: readonly ChatSummary[], chat: ChatSummary): ChatSummary[] => [chat, ...shown.filter(({ id }) => id !== chat.id)];
