import { expect, it } from "vitest";

import type { ChatSummary } from "@/server/chat/view";

import { withFirstPage, withOlder, withStarted } from "./chat-list";

const chat = (id: string, day: number, title = id): ChatSummary => ({ id, title, updatedAt: `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`, needsYou: false });
const ids = (list: ChatSummary[]) => list.map(({ id }) => id);

it("keeps older chats that were loaded, and drops one that was deleted elsewhere", () => {
  const shown = [chat("d", 4), chat("c", 3), chat("b", 2), chat("a", 1)];
  const page = { chats: [chat("e", 5), chat("d", 4, "Renamed")], nextCursor: "more" };
  const next = withFirstPage(shown, page);
  expect(ids(next)).toEqual(["e", "d", "c", "b", "a"]);
  expect(next[1]!.title).toBe("Renamed");
  expect(ids(withFirstPage(shown, { chats: [chat("d", 4), chat("a", 1)], nextCursor: null }))).toEqual(["d", "a"]);
  expect(withFirstPage(shown, { chats: [], nextCursor: null })).toEqual([]);
});

it("does not show a chat twice when it moved between pages", () => {
  expect(ids(withOlder([chat("b", 5)], [chat("b", 2), chat("a", 1)]))).toEqual(["b", "a"]);
  expect(ids(withStarted([chat("a", 2), chat("b", 1)], chat("b", 3)))).toEqual(["b", "a"]);
});
