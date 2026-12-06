import { and, eq, sql } from "drizzle-orm";

import { db } from "../db/client";
import { assistantSavedConversations } from "../db/schema";
import type { AssistantExchange, SavedAssistantConversation } from "./contract";
import { parseSavedExchanges } from "./saved-contract";

const table = assistantSavedConversations;

function toSaved(row: typeof table.$inferSelect): SavedAssistantConversation {
  const exchanges = parseSavedExchanges(row.exchanges);
  if (!exchanges) throw new Error("Invalid saved assistant conversation");
  return { revision: row.revision, exchanges, updatedAt: row.updatedAt.toISOString() };
}

export async function savedChatIsAvailable(): Promise<boolean> {
  try {
    const result = await db.execute<{ ready: boolean }>(
      sql`select to_regclass('public.assistant_saved_conversations') is not null as ready`,
    );
    return result.rows[0]?.ready === true;
  } catch {
    return false;
  }
}

export const savedAssistantConversations = {
  async read(userId: string): Promise<SavedAssistantConversation | null> {
    const [row] = await db.select().from(table).where(eq(table.userId, userId)).limit(1);
    return row ? toSaved(row) : null;
  },

  async write(userId: string, revision: string | null, exchanges: AssistantExchange[]): Promise<SavedAssistantConversation | null> {
    if (revision === null) {
      const [created] = await db.insert(table).values({ userId, exchanges }).onConflictDoNothing({ target: table.userId }).returning();
      return created ? toSaved(created) : null;
    }
    const [updated] = await db.update(table).set({
      exchanges,
      revision: crypto.randomUUID(),
      updatedAt: new Date(),
    }).where(and(eq(table.userId, userId), eq(table.revision, revision))).returning();
    return updated ? toSaved(updated) : null;
  },

  async remove(userId: string, revision: string): Promise<boolean> {
    const [deleted] = await db.delete(table).where(and(eq(table.userId, userId), eq(table.revision, revision)))
      .returning({ userId: table.userId });
    return Boolean(deleted);
  },
};
