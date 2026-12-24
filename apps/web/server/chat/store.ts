import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, exists, inArray, lt, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { conversations, conversationSteps, conversationTurns, conversationWaits } from "../db/schema";
import { countAttention, readAttention } from "./attention";
import type { Attention, ChatStep, ChatTurn, ConversationList, ConversationView, StepStatus, TurnProblem, TurnStatus } from "./contract";
import { turnProblems } from "./contract";
import { readRecords } from "./records";
import { importSavedConversation } from "./saved-import";
import { readShown, type Shown } from "./shown";
import { titleFrom } from "./title";
import { settleWaits } from "./waits";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type TurnRow = typeof conversationTurns.$inferSelect;
type StepRow = typeof conversationSteps.$inferSelect;

/** Renewed while an answer is written. Long enough for a slow query, short enough that a restart is noticed soon. */
export const leaseMs = 20_000;
export const turnsPerPage = 30;
const lease = sql`now() + ${leaseMs / 1_000} * interval '1 second'`;

const readCursor = (value: string | null): { at: string; id: string } | null => {
  if (!value) return null;
  const [at, id] = Buffer.from(value, "base64url").toString("utf8").split("|");
  return at && id && /^[\d :.+-]{10,40}$/.test(at) && /^[0-9a-f-]{36}$/.test(id) ? { at, id } : null;
};

export async function listConversations(db: Database, userId: string, input: { cursor: string | null; limit: number }): Promise<ConversationList & { attention: Attention }> {
  await importSavedConversation(db, userId);
  const attention = await readAttention(db, userId, 100);
  const cursor = readCursor(input.cursor);
  const waiting = sql.param(attention.map(({ id }) => id));
  const { rows } = await db.execute<{ id: string; title: string; updated_at: string; needs_you: boolean }>(sql`
    select c.id, c.title, c.updated_at::text as updated_at, exists (
      select 1 from conversation_turns t join conversation_waits w on w.turn_id = t.id
      where t.conversation_id = c.id and w.status = 'waiting' and w.record_id = any(${waiting}::uuid[])) as needs_you
    from conversations c where c.user_id = ${userId}
      ${cursor ? sql`and (c.updated_at, c.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)` : sql``}
    order by c.updated_at desc, c.id desc limit ${input.limit + 1}`);
  const page = rows.slice(0, input.limit);
  const last = rows.length > input.limit ? page.at(-1) : undefined;
  return {
    chats: page.map((row) => ({ id: row.id, title: row.title, updatedAt: new Date(row.updated_at).toISOString(), needsYou: row.needs_you })),
    nextCursor: last ? Buffer.from(`${last.updated_at}|${last.id}`).toString("base64url") : null,
    attention: countAttention(attention),
  };
}

const owned = (userId: string, id: string) => and(eq(conversations.id, id), eq(conversations.userId, userId));

export async function renameConversation(db: Database, userId: string, id: string, title: string): Promise<boolean> {
  // The order follows the last message, so a new name does not move the chat.
  return (await db.update(conversations).set({ title }).where(owned(userId, id)).returning({ id: conversations.id })).length > 0;
}

/** Applications, campaigns and research stay: they are records of their own. */
export async function deleteConversation(db: Database, userId: string, id: string): Promise<boolean> {
  return (await db.delete(conversations).where(owned(userId, id)).returning({ id: conversations.id })).length > 0;
}

export const stepView = (row: Pick<StepRow, "id" | "tool" | "status" | "label" | "shown">): ChatStep =>
  ({ id: row.id, tool: row.tool, status: row.status, label: row.label, ...readShown(row.shown) });

const problemOf = (value: string | null): TurnProblem | null => value === null ? null : turnProblems.find((known) => known === value) ?? "unexpected";
const abandoned = (turn: Pick<TurnRow, "status" | "leaseUntil">, now: number) => turn.status === "running" && (turn.leaseUntil?.getTime() ?? 0) < now;

async function viewTurns(db: Database, rows: TurnRow[]): Promise<ChatTurn[]> {
  const ids = rows.map(({ id }) => id);
  if (!ids.length) return [];
  const steps = await db.select({
    id: conversationSteps.id, turnId: conversationSteps.turnId, tool: conversationSteps.tool, status: conversationSteps.status,
    label: conversationSteps.label, shown: conversationSteps.shown,
  }).from(conversationSteps).where(inArray(conversationSteps.turnId, ids)).orderBy(asc(conversationSteps.position));
  const waits = await db.select().from(conversationWaits).where(inArray(conversationWaits.turnId, ids)).orderBy(asc(conversationWaits.createdAt), asc(conversationWaits.id));
  const now = Date.now();
  return rows.map((turn) => {
    const wait = waits.filter(({ turnId }) => turnId === turn.id).at(-1);
    return {
      id: turn.id, message: turn.message, reply: turn.reply, status: turn.status, problem: problemOf(turn.problem),
      steps: steps.filter(({ turnId }) => turnId === turn.id).map(stepView),
      wait: wait ? { kind: wait.kind, recordId: wait.recordId, status: wait.status } : null,
      resumable: (turn.status === "waiting" && wait?.status !== "waiting") || abandoned(turn, now),
      createdAt: turn.createdAt.toISOString(),
    };
  });
}

export async function readTurn(db: Database, turnId: string): Promise<ChatTurn | null> {
  const [view] = await viewTurns(db, await db.select().from(conversationTurns).where(eq(conversationTurns.id, turnId)));
  return view ?? null;
}

/** The chat as it stands now. Decisions made anywhere else in Karera are picked up here. */
export async function readConversation(db: Database, userId: string, id: string, before: number | null = null): Promise<ConversationView | null> {
  const [chat] = await db.select().from(conversations).where(owned(userId, id));
  if (!chat) return null;
  await settleWaits(db, userId, id);
  const rows = await db.select().from(conversationTurns)
    .where(and(eq(conversationTurns.conversationId, id), before === null ? undefined : lt(conversationTurns.position, before)))
    .orderBy(desc(conversationTurns.position)).limit(turnsPerPage + 1);
  const page = rows.slice(0, turnsPerPage).reverse();
  const turns = await viewTurns(db, page);
  return {
    id: chat.id, title: chat.title, turns, records: await readRecords(db, userId, turns),
    olderBefore: rows.length > turnsPerPage ? page[0]?.position ?? null : null,
  };
}

export type Begun =
  | { state: "started"; turn: TurnRow; runId: string; title: string }
  | { state: "known"; turn: TurnRow; title: string }
  | { state: "busy" }
  | { state: "not_found" };

/** Stores the message before anything else happens. Sending the same turn id again does not add it twice. */
export async function beginTurn(db: Database, userId: string, input: { conversationId: string; turnId: string; message: string }): Promise<Begun> {
  return db.transaction(async (tx) => {
    await tx.insert(conversations).values({ id: input.conversationId, userId, title: titleFrom(input.message) }).onConflictDoNothing();
    const [chat] = await tx.select().from(conversations).where(owned(userId, input.conversationId)).for("update");
    // The id belongs to someone else, or the chat was deleted. Both look the same from outside.
    if (!chat) return { state: "not_found" };
    const [known] = await tx.select().from(conversationTurns).where(eq(conversationTurns.id, input.turnId));
    if (known) return known.conversationId === chat.id ? { state: "known", turn: known, title: chat.title } : { state: "not_found" };
    const [last] = await tx.select().from(conversationTurns).where(eq(conversationTurns.conversationId, chat.id)).orderBy(desc(conversationTurns.position)).limit(1);
    const [running] = await tx.select().from(conversationTurns).where(and(eq(conversationTurns.conversationId, chat.id), eq(conversationTurns.status, "running")));
    if (running && !abandoned(running, Date.now())) return { state: "busy" };
    if (running) {
      await tx.update(conversationTurns).set({ status: "failed", problem: "interrupted", runId: null, leaseUntil: null, finishedAt: new Date() }).where(eq(conversationTurns.id, running.id));
      await endSteps(tx, running.id);
    }
    const runId = randomUUID();
    const [turn] = await tx.insert(conversationTurns).values({
      id: input.turnId, conversationId: chat.id, position: (last?.position ?? 0) + 1, message: input.message, runId, leaseUntil: lease,
    }).returning();
    if (!turn) throw new Error("Turn was not stored");
    await tx.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, chat.id));
    return { state: "started", turn, runId, title: chat.title };
  });
}

/** Takes over a turn whose wait has ended or whose server is gone. Only one caller gets it. */
export async function claimTurn(db: Database, userId: string, input: { conversationId: string; turnId: string }): Promise<Begun> {
  await settleWaits(db, userId, input.conversationId);
  return db.transaction(async (tx) => {
    const [chat] = await tx.select().from(conversations).where(owned(userId, input.conversationId)).for("update");
    if (!chat) return { state: "not_found" };
    const [turn] = await tx.select().from(conversationTurns).where(and(eq(conversationTurns.id, input.turnId), eq(conversationTurns.conversationId, chat.id)));
    if (!turn) return { state: "not_found" };
    const [running] = await tx.select({ id: conversationTurns.id, status: conversationTurns.status, leaseUntil: conversationTurns.leaseUntil }).from(conversationTurns)
      .where(and(eq(conversationTurns.conversationId, chat.id), eq(conversationTurns.status, "running")));
    if (running && (running.id !== turn.id || !abandoned(running, Date.now()))) return { state: "busy" };
    if (turn.status === "waiting") {
      const [open] = await tx.select({ id: conversationWaits.id }).from(conversationWaits)
        .where(and(eq(conversationWaits.turnId, turn.id), eq(conversationWaits.status, "waiting"))).limit(1);
      if (open) return { state: "known", turn, title: chat.title };
    } else if (turn.status !== "running") return { state: "known", turn, title: chat.title };
    const runId = randomUUID();
    const [claimed] = await tx.update(conversationTurns).set({ status: "running", problem: null, runId, leaseUntil: lease, stopRequestedAt: null })
      .where(eq(conversationTurns.id, turn.id)).returning();
    if (!claimed) throw new Error("Turn was not claimed");
    return { state: "started", turn: claimed, runId, title: chat.title };
  });
}

const mine = (turnId: string, runId: string) => and(eq(conversationTurns.id, turnId), eq(conversationTurns.runId, runId));

/** Keeps the turn, and saves the text so far for other tabs. Says when the person pressed Stop or the turn is no longer ours. */
export async function renewTurn(db: Database, turnId: string, runId: string, reply: string): Promise<"ok" | "stop" | "lost"> {
  const [row] = await db.update(conversationTurns).set({ leaseUntil: lease, reply }).where(mine(turnId, runId)).returning({ stop: conversationTurns.stopRequestedAt });
  return row ? row.stop ? "stop" : "ok" : "lost";
}

export async function requestStop(db: Database, userId: string, input: { conversationId: string; turnId: string }): Promise<boolean> {
  const [chat] = await db.select({ id: conversations.id }).from(conversations).where(owned(userId, input.conversationId));
  if (!chat) return false;
  await db.update(conversationTurns).set({ stopRequestedAt: new Date() })
    .where(and(eq(conversationTurns.id, input.turnId), eq(conversationTurns.conversationId, chat.id), eq(conversationTurns.status, "running")));
  return true;
}

/** A tool that was cut off has no result, so it must not look like it is still going. */
const endSteps = (tx: Transaction, turnId: string) => tx.update(conversationSteps).set({ status: "failed", finishedAt: new Date() })
  .where(and(eq(conversationSteps.turnId, turnId), eq(conversationSteps.status, "running")));

export type TurnEnd = { status: Exclude<TurnStatus, "running">; problem: TurnProblem | null; reply: string; model: string | null; inputTokens: number; outputTokens: number };
export async function finishTurn(db: Database, turnId: string, runId: string, end: TurnEnd): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(conversationTurns).set({
      ...end, runId: null, leaseUntil: null, finishedAt: end.status === "waiting" ? null : new Date(),
    }).where(mine(turnId, runId)).returning({ id: conversationTurns.id });
    if (!row) return false;
    if (end.status !== "waiting") await endSteps(tx, turnId);
    return true;
  });
}

/** The call id of a tool that a button runs without the model. */
export const buttonCall = "button";
export type StepKey = { turnId: string; runId: string; callId: string };
export type StoredStep = { row: StepRow; fresh: boolean };

/** Records that a tool is about to run. An earlier attempt with the same call id is returned instead. */
export async function openStep(db: Database, key: StepKey, step: { tool: string; label: string }): Promise<StoredStep | null> {
  return db.transaction(async (tx) => {
    const [turn] = await tx.select({ id: conversationTurns.id }).from(conversationTurns).where(mine(key.turnId, key.runId)).for("update");
    if (!turn) return null;
    const [known] = await tx.select().from(conversationSteps).where(and(eq(conversationSteps.turnId, key.turnId), eq(conversationSteps.callId, key.callId)));
    if (known) return { row: known, fresh: false };
    const [last] = await tx.select({ position: conversationSteps.position }).from(conversationSteps)
      .where(eq(conversationSteps.turnId, key.turnId)).orderBy(desc(conversationSteps.position)).limit(1);
    const [row] = await tx.insert(conversationSteps).values({ turnId: key.turnId, callId: key.callId, position: (last?.position ?? 0) + 1, ...step }).returning();
    return row ? { row, fresh: true } : null;
  });
}

/** How far the tool behind a button got. Empty for a turn the model answers. */
export const stepsOfButton = async (db: Database, turnId: string): Promise<StepStatus[]> =>
  (await db.select({ status: conversationSteps.status }).from(conversationSteps).where(and(eq(conversationSteps.turnId, turnId), eq(conversationSteps.callId, buttonCall)))).map(({ status }) => status);

/** Only the run that holds the turn may write. One that lost it could otherwise replace a newer result. */
export async function updateStep(db: Database, runId: string, stepId: string, change: { status?: StepStatus; label?: string; shown?: Shown; output?: unknown }): Promise<ChatStep | null> {
  const [row] = await db.update(conversationSteps).set({ ...change, ...(change.status && change.status !== "running" ? { finishedAt: new Date() } : {}) })
    .where(and(eq(conversationSteps.id, stepId), exists(db.select({ one: sql`1` }).from(conversationTurns)
      .where(and(eq(conversationTurns.id, conversationSteps.turnId), eq(conversationTurns.runId, runId)))))).returning();
  return row ? stepView(row) : null;
}
