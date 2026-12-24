import { eq } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../db/client";
import { assistantSavedConversations, conversations, conversationSteps, conversationTurns } from "../db/schema";
import { titleFrom } from "./title";

// The shape earlier versions saved. Read loosely: text is never dropped because something beside it is unknown.
const match = z.object({
  title: z.string(), company: z.string(), location: z.string().catch(""), provider: z.string().catch(""), board: z.string().catch(""), postingId: z.string().catch(""),
});
const exchange = z.object({
  user: z.string().min(1),
  assistant: z.object({
    text: z.string().catch(""),
    jobSearch: z.object({ matches: z.array(match).catch([]) }).optional().catch(undefined),
  }).catch({ text: "" }),
});

function postingUrl({ provider, board, postingId }: z.infer<typeof match>): string | null {
  if (!/^[\w-]{1,80}$/.test(board) || !/^[\w-]{1,80}$/.test(postingId)) return null;
  return provider === "Lever" ? `https://jobs.lever.co/${board}/${postingId}` : provider === "Greenhouse" ? `https://job-boards.greenhouse.io/${board}/jobs/${postingId}` : null;
}

/**
 * Moves the one chat that earlier versions saved into the list of chats. The
 * row lock makes two tabs take turns, and the second one finds nothing left.
 */
export async function importSavedConversation(db: Database, userId: string): Promise<string | null> {
  const [present] = await db.select({ userId: assistantSavedConversations.userId }).from(assistantSavedConversations).where(eq(assistantSavedConversations.userId, userId));
  if (!present) return null;
  return db.transaction(async (tx) => {
    const [saved] = await tx.select().from(assistantSavedConversations).where(eq(assistantSavedConversations.userId, userId)).for("update");
    if (!saved) return null;
    const parsed = z.array(exchange).min(1).safeParse(saved.exchanges);
    // An unreadable row stays where it is rather than being deleted unseen.
    if (!parsed.success) return null;
    const exchanges = parsed.data;
    const [chat] = await tx.insert(conversations).values({ userId, title: titleFrom(exchanges[0]?.user ?? "Earlier chat"), createdAt: saved.updatedAt, updatedAt: saved.updatedAt }).returning({ id: conversations.id });
    if (!chat) throw new Error("Saved chat was not moved");
    for (const [index, { user, assistant }] of exchanges.entries()) {
      const [turn] = await tx.insert(conversationTurns).values({
        conversationId: chat.id, position: index + 1, message: user, reply: assistant.text, status: "done", createdAt: saved.updatedAt, finishedAt: saved.updatedAt,
      }).returning({ id: conversationTurns.id });
      const found = assistant.jobSearch?.matches ?? [];
      if (!turn || !found.length) continue;
      await tx.insert(conversationSteps).values({
        turnId: turn.id, position: 1, callId: "saved", tool: "search_jobs", status: "done", label: `Found ${found.length} ${found.length === 1 ? "job" : "jobs"}`,
        shown: {
          sources: found.flatMap((job) => { const url = postingUrl(job); return url ? [{ label: job.title, url }] : []; }),
          detail: found.map(({ title, company, location }) => [title, company, location].filter(Boolean).join(", ")),
        }, finishedAt: saved.updatedAt,
      });
    }
    await tx.delete(assistantSavedConversations).where(eq(assistantSavedConversations.userId, userId));
    return chat.id;
  });
}
