import type { Card, ChatRecords, ChatStep, ChatTurn, ConversationView, StreamEvent } from "@/server/chat/view";

/** The chat on screen. Every change goes through these functions, so what a tab shows never depends on timing. */
export type Thread = Omit<ConversationView, "id">;

export const emptyThread: Thread = { title: "", turns: [], records: { applications: {}, campaigns: {}, research: {} }, olderBefore: null };

export const newTurn = (id: string, message: string): ChatTurn =>
  ({ id, message, reply: "", status: "running", problem: null, steps: [], wait: null, resumable: false, createdAt: new Date().toISOString() });

const put = <T extends { id: string }>(items: readonly T[], item: T): T[] =>
  items.some(({ id }) => id === item.id) ? items.map((old) => old.id === item.id ? item : old) : [...items, item];
const merge = (a: ChatRecords, b: ChatRecords): ChatRecords =>
  ({ applications: { ...a.applications, ...b.applications }, campaigns: { ...a.campaigns, ...b.campaigns }, research: { ...a.research, ...b.research } });
const change = (thread: Thread, turnId: string, edit: (turn: ChatTurn) => ChatTurn): Thread =>
  ({ ...thread, turns: thread.turns.map((turn) => turn.id === turnId ? edit(turn) : turn) });

export const withTurn = (thread: Thread, turn: ChatTurn): Thread => ({ ...thread, turns: put(thread.turns, turn) });
export const withoutTurn = (thread: Thread, turnId: string): Thread => ({ ...thread, turns: thread.turns.filter(({ id }) => id !== turnId) });

export function withEvent(thread: Thread, turnId: string, event: StreamEvent): Thread {
  switch (event.type) {
    case "started": return { ...withTurn(thread, event.turn), title: event.title };
    case "text": return change(thread, turnId, (turn) => ({ ...turn, reply: turn.reply + event.delta }));
    case "reply": return change(thread, turnId, (turn) => ({ ...turn, reply: event.text }));
    case "step": {
      const next = change(thread, turnId, (turn) => ({ ...turn, steps: put<ChatStep>(turn.steps, event.step) }));
      return event.records ? { ...next, records: merge(next.records, event.records) } : next;
    }
    case "finished": return { ...withTurn(thread, event.turn), records: merge(thread.records, event.records) };
    case "busy": return thread;
  }
}

/** The server's newest page over what is shown. Older messages that were loaded stay, and unchanged turns keep their identity. */
export function withView(thread: Thread, view: ConversationView): Thread {
  const first = view.turns[0]?.id;
  const at = thread.turns.findIndex(({ id }) => id === first);
  const older = at > 0 ? thread.turns.slice(0, at) : [];
  const shown = new Map(thread.turns.map((turn) => [turn.id, turn]));
  const turns = view.turns.map((turn) => {
    const old = shown.get(turn.id);
    return old && JSON.stringify(old) === JSON.stringify(turn) ? old : turn;
  });
  return { title: view.title, turns: [...older, ...turns], records: merge(thread.records, view.records), olderBefore: older.length ? thread.olderBefore : view.olderBefore };
}

export function withOlder(thread: Thread, page: ConversationView): Thread {
  const shown = new Set(thread.turns.map(({ id }) => id));
  return { ...thread, turns: [...page.turns.filter(({ id }) => !shown.has(id)), ...thread.turns], records: merge(page.records, thread.records), olderBefore: page.olderBefore };
}

/** What a card is about. A question or a list of jobs is replaced by the next one. */
export const cardKey = (card: Card): string => "id" in card ? `${card.type}:${card.id}` : card.type;

/** One card per subject in a turn: the last one says how it stands. */
export function cardsOf(turn: ChatTurn): { key: string; stepId: string; card: Card }[] {
  const found = new Map<string, { key: string; stepId: string; card: Card }>();
  for (const { id, card } of turn.steps) {
    if (!card) continue;
    const key = cardKey(card);
    found.delete(key);
    found.set(key, { key, stepId: id, card });
  }
  // The assistant also looks at everything to find one record. The answer is then about that record, not about what else waits.
  if ([...found.values()].some(({ card }) => card.type === "research" || card.type === "application" || card.type === "campaign")) found.delete("attention");
  return [...found.values()];
}

/** The newest step that shows each subject. Only there is it drawn in full, with its buttons. */
export function newestCards(turns: readonly ChatTurn[]): Map<string, string> {
  return new Map(turns.flatMap((turn) => cardsOf(turn).map(({ key, stepId }) => [key, stepId] as const)));
}

const moving = new Set(["preparing", "queued", "submitting", "reading"]);
/** Something in this chat changes by itself soon, so look again quickly. */
export function isMoving({ turns, records }: Thread): boolean {
  return turns.some(({ status }) => status === "running")
    || [...Object.values(records.applications), ...Object.values(records.research)].some(({ status }) => moving.has(status));
}
