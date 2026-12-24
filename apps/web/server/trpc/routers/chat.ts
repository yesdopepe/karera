import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { activityInput, readActivity } from "../../activity/feed";
import { countAttention, readAttention } from "../../chat/attention";
import { conversationId, maxTitleLength } from "../../chat/contract";
import { deleteConversation, listConversations, readConversation, renameConversation, requestStop } from "../../chat/store";
import { declineWait } from "../../chat/waits";
import { protectedProcedure, router } from "../init";

const missing = () => new TRPCError({ code: "NOT_FOUND", message: "This chat no longer exists." });
const byId = z.object({ conversationId }).strict();
const byTurn = byId.extend({ turnId: z.uuid() }).strict();

/** Chats and what waits for the person. Messages go through /api/chat, because answers are streamed. */
export const chatRouter = router({
  list: protectedProcedure.input(z.object({ cursor: z.string().max(200).nullable().default(null), limit: z.number().int().min(1).max(100).default(25) }).strict())
    .query(({ ctx, input }) => listConversations(ctx.db, ctx.session.user.id, input)),

  get: protectedProcedure.input(byId.extend({ before: z.number().int().min(1).nullable().default(null) }).strict()).query(async ({ ctx, input }) => {
    const chat = await readConversation(ctx.db, ctx.session.user.id, input.conversationId, input.before);
    if (!chat) throw missing();
    return chat;
  }),

  rename: protectedProcedure.input(byId.extend({ title: z.string().trim().min(1, "Enter a name.").max(maxTitleLength) }).strict()).mutation(async ({ ctx, input }) => {
    if (!await renameConversation(ctx.db, ctx.session.user.id, input.conversationId, input.title)) throw missing();
    return { title: input.title };
  }),

  delete: protectedProcedure.input(byId).mutation(async ({ ctx, input }) => {
    if (!await deleteConversation(ctx.db, ctx.session.user.id, input.conversationId)) throw missing();
    return { deleted: true };
  }),

  stop: protectedProcedure.input(byTurn).mutation(async ({ ctx, input }) => {
    if (!await requestStop(ctx.db, ctx.session.user.id, input)) throw missing();
    return { stopping: true };
  }),

  /** "Not now" on a card that asks for approval. It can only say no. */
  decline: protectedProcedure.input(byTurn).mutation(async ({ ctx, input }) => ({ declined: await declineWait(ctx.db, ctx.session.user.id, input) })),

  attention: protectedProcedure.query(async ({ ctx }) => {
    const items = await readAttention(ctx.db, ctx.session.user.id);
    return { items, counts: countAttention(items) };
  }),

  activity: protectedProcedure.input(activityInput).query(({ ctx, input }) => readActivity(ctx.db, ctx.session.user.id, input)),
});
