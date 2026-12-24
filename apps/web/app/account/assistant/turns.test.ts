import { expect, it } from "vitest";

import type { Card, ChatStep, ChatTurn, ConversationView } from "@/server/chat/view";

import { cardsOf, emptyThread, isMoving, newestCards, newTurn, withEvent, withOlder, withTurn, withView, type Thread } from "./turns";

const step = (id: string, card: Card | null = null, status: ChatStep["status"] = "done"): ChatStep => ({ id, tool: "x", status, label: id, detail: [], sources: [], card });
const turn = (id: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({ ...newTurn(id, `Message ${id}`), status: "done", createdAt: "2026-01-01T00:00:00.000Z", ...extra });
const view = (turns: ChatTurn[], olderBefore: number | null = null): ConversationView => ({ ...emptyThread, id: "chat", title: "Chat", turns, olderBefore });
const ids = ({ turns }: Thread) => turns.map(({ id }) => id);

it("builds an answer from the stream, then takes the stored one", () => {
  let thread = withTurn(emptyThread, newTurn("a", "Hello"));
  thread = withEvent(thread, "a", { type: "started", conversationId: "chat", title: "Hello", turn: newTurn("a", "Hello") });
  thread = withEvent(thread, "a", { type: "step", step: step("s", null, "running") });
  thread = withEvent(thread, "a", { type: "step", step: step("s") });
  thread = withEvent(withEvent(thread, "a", { type: "text", delta: "Hi " }), "a", { type: "text", delta: "there" });
  expect(thread.title).toBe("Hello");
  expect(thread.turns).toHaveLength(1);
  expect(thread.turns[0]).toMatchObject({ reply: "Hi there", steps: [{ id: "s", status: "done" }] });
  // After a restart, or when a sentence was not true, the text starts again.
  expect(withEvent(withEvent(thread, "a", { type: "reply", text: "Good " }), "a", { type: "text", delta: "day" }).turns[0]!.reply).toBe("Good day");
  const stored = turn("a", { reply: "Hi there." });
  expect(withEvent(thread, "a", { type: "finished", turn: stored, records: emptyThread.records }).turns).toEqual([stored]);
});

it("knows what a card is about as soon as the card appears", () => {
  const research = { r1: { id: "r1" } } as unknown as Thread["records"]["research"];
  const thread = withEvent(withTurn(emptyThread, newTurn("a", "Hello")), "a", { type: "step", step: step("s", { type: "research", id: "r1" }, "running"), records: { ...emptyThread.records, research } });
  expect(thread.records.research).toEqual(research);
  expect(thread.turns[0]!.steps).toHaveLength(1);
});

it("keeps older messages that were loaded when the newest page is read again", () => {
  const start = withView(emptyThread, view([turn("c"), turn("d")], 3));
  const all = withOlder(start, view([turn("a"), turn("b"), turn("c")]));
  expect(ids(all)).toEqual(["a", "b", "c", "d"]);
  const next = withView(all, view([turn("c"), turn("d", { reply: "Changed" }), turn("e")], 3));
  expect(ids(next)).toEqual(["a", "b", "c", "d", "e"]);
  expect(next.olderBefore).toBeNull();
  expect(next.turns[2]).toBe(all.turns[2]);
  expect(next.turns[3]!.reply).toBe("Changed");
});

it("does not leave a gap when many messages were written in another tab", () => {
  expect(ids(withView(withView(emptyThread, view([turn("a")])), view([turn("x"), turn("y")], 9)))).toEqual(["x", "y"]);
});

it("shows each record once in a turn and in full only where it was mentioned last", () => {
  const application: Card = { type: "application", id: "1" };
  const turns = [
    turn("a", { steps: [step("s1", application), step("s2", { type: "jobs", jobs: [], total: 1, href: "/x" }), step("s3", application)] }),
    turn("b", { steps: [step("s4", application)] }),
  ];
  expect(cardsOf(turns[0]!).map(({ stepId }) => stepId)).toEqual(["s2", "s3"]);
  expect(Object.fromEntries(newestCards(turns))).toEqual({ "application:1": "s4", jobs: "s2" });
});

it("looks again quickly only while something is going on", () => {
  expect(isMoving(withView(emptyThread, view([turn("a")])))).toBe(false);
  expect(isMoving(withView(emptyThread, view([turn("a", { status: "running" })])))).toBe(true);
});

it("shows what waits only when nothing more exact was found", () => {
  const all = step("all", { type: "attention", items: [] });
  expect(cardsOf(turn("a", { steps: [all] })).map(({ key }) => key)).toEqual(["attention"]);
  expect(cardsOf(turn("b", { steps: [all, step("one", { type: "research", id: "r1" })] })).map(({ key }) => key)).toEqual(["research:r1"]);
  // Asked for both: neither may go missing.
  expect(cardsOf(turn("c", { steps: [all, step("jobs", { type: "jobs", jobs: [], total: 0, href: "/account/jobs" })] })).map(({ key }) => key)).toEqual(["attention", "jobs"]);
});
