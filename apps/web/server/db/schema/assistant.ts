import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";

const createdAt = timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

/** One chat. A person can have many. */
export const conversations = pgTable("conversations", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  createdAt,
  // The last message, which is what the list is sorted by.
  updatedAt,
}, (table) => [
  index("conversations_user_updated_idx").on(table.userId, table.updatedAt.desc(), table.id.desc()),
]).enableRLS();

export const turnStatuses = ["running", "waiting", "done", "failed", "stopped"] as const;
export type TurnStatus = typeof turnStatuses[number];

/** One message from the person and everything Karera did to answer it. Also the id of the agent's checkpoint thread. */
export const conversationTurns = pgTable("conversation_turns", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  message: text("message").notNull(),
  reply: text("reply").default("").notNull(),
  status: text("status").$type<TurnStatus>().default("running").notNull(),
  // A closed label that explains a failed or stopped turn.
  problem: text("problem"),
  // Who is working on it. A run that stops renewing the lease can be picked up again.
  runId: uuid("run_id"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  stopRequestedAt: timestamp("stop_requested_at", { withTimezone: true }),
  model: text("model"),
  inputTokens: integer("input_tokens").default(0).notNull(),
  outputTokens: integer("output_tokens").default(0).notNull(),
  createdAt,
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("conversation_turns_position_unique").on(table.conversationId, table.position),
  // Two tabs cannot start two answers in one chat.
  uniqueIndex("conversation_turns_one_running").on(table.conversationId).where(sql`${table.status} = 'running'`),
  check("conversation_turns_status", sql`${table.status} in ('running', 'waiting', 'done', 'failed', 'stopped')`),
]).enableRLS();

export const stepStatuses = ["running", "done", "failed"] as const;
export type StepStatus = typeof stepStatuses[number];

/** One tool call, stored before it runs. A finished one is never run again. */
export const conversationSteps = pgTable("conversation_steps", {
  id: uuid("id").defaultRandom().primaryKey(),
  turnId: uuid("turn_id").notNull().references(() => conversationTurns.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  // The model's id for this call, unique within the turn.
  callId: text("call_id").notNull(),
  tool: text("tool").notNull(),
  status: text("status").$type<StepStatus>().default("running").notNull(),
  label: text("label").notNull(),
  // What the person sees: sources, details and a card. Checked when read.
  shown: jsonb("shown").$type<Record<string, unknown>>().default({}).notNull(),
  // What the model was told. Kept so that a resumed turn does not repeat the work.
  output: jsonb("output").$type<unknown>(),
  createdAt,
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("conversation_steps_call_unique").on(table.turnId, table.callId),
  uniqueIndex("conversation_steps_position_unique").on(table.turnId, table.position),
  check("conversation_steps_status", sql`${table.status} in ('running', 'done', 'failed')`),
]).enableRLS();

export const waitStatuses = ["waiting", "approved", "declined", "expired", "gone"] as const;
export type WaitStatus = typeof waitStatuses[number];

/**
 * The agent stopped here until the person decides about one record. It holds no
 * permission itself: "approved" needs the feature's own approval row.
 */
export const conversationWaits = pgTable("conversation_waits", {
  id: uuid("id").defaultRandom().primaryKey(),
  turnId: uuid("turn_id").notNull().references(() => conversationTurns.id, { onDelete: "cascade" }),
  callId: text("call_id").notNull(),
  kind: text("kind").$type<"application" | "campaign">().notNull(),
  recordId: uuid("record_id").notNull(),
  // What could be approved when the agent asked. Null while answers are missing.
  askedHash: text("asked_hash"),
  status: text("status").$type<WaitStatus>().default("waiting").notNull(),
  // The approval that ended the wait, and the content it covers.
  approvalId: uuid("approval_id"),
  approvedHash: text("approved_hash"),
  createdAt,
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("conversation_waits_call_unique").on(table.turnId, table.callId),
  index("conversation_waits_record_idx").on(table.kind, table.recordId),
  check("conversation_waits_kind", sql`${table.kind} in ('application', 'campaign')`),
  check("conversation_waits_status", sql`${table.status} in ('waiting', 'approved', 'declined', 'expired', 'gone')`),
  check("conversation_waits_approved", sql`${table.status} <> 'approved' or (${table.approvalId} is not null and ${table.approvedHash} is not null)`),
]).enableRLS();

/** The one saved chat of earlier versions. Read once, moved into `conversations`, then deleted. */
export const assistantSavedConversations = pgTable(
  "assistant_saved_conversations",
  {
    userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
    revision: uuid("revision").defaultRandom().notNull(),
    exchanges: jsonb("exchanges").$type<unknown>().notNull(),
    updatedAt,
  },
  (table) => [
    check("assistant_saved_conversations_bounded_exchanges", sql`
      CASE WHEN jsonb_typeof(${table.exchanges}) = 'array'
        THEN jsonb_array_length(${table.exchanges}) BETWEEN 1 AND 12
          AND octet_length(${table.exchanges}::text) <= 65536
        ELSE false
      END
    `),
  ],
).enableRLS();
