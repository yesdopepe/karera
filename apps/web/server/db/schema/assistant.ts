import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import type { AssistantExchange } from "../../assistant/contract";
import { user } from "./auth";

export const assistantSavedConversations = pgTable(
  "assistant_saved_conversations",
  {
    userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
    revision: uuid("revision").defaultRandom().notNull(),
    exchanges: jsonb("exchanges").$type<AssistantExchange[]>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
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
