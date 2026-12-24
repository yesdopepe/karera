import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { campaignsOutput, restMeta } from "../../api/rest";
import { approveInput, campaignIdInput, campaignSettingsInput, draftEmailInput } from "../../campaigns/contract";
import { CampaignError, combineDrafts, deleteDraft, removeRecipient, updateDraftEmail, updateSettings, type Actor } from "../../campaigns/drafts";
import { approveCampaign, blockRecipient, cancelCampaign, pauseByUser, resolveUnknown, resumeCampaign } from "../../campaigns/lifecycle";
import { listCampaigns, readCampaign } from "../../campaigns/view";
import { createGmailProvider } from "../../mail/connection";
import type { TRPCContext } from "../context";
import { protectedProcedure, router } from "../init";

type SignedIn = { db: TRPCContext["db"]; requestId: string; session: NonNullable<TRPCContext["session"]> };

const actorOf = ({ session, requestId }: SignedIn): Actor => ({ userId: session.user.id, userName: session.user.name, requestId });

async function safely<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof CampaignError) throw new TRPCError({ code: error.code, message: error.message });
    throw error;
  }
}

/** Every change returns the campaign as it is now, so the page never guesses. */
async function current(ctx: SignedIn, campaignId: string) {
  const gmail = await createGmailProvider(ctx.db).status(ctx.session.user.id);
  return safely(readCampaign(ctx.db, actorOf(ctx), campaignId, gmail));
}

const emailInput = campaignIdInput.extend({ messageId: z.uuid() }).strict();

export const campaignRouter = router({
  list: protectedProcedure
    .meta(restMeta("GET", "/campaigns", "Emails", "List campaigns", "Up to 100 campaigns with their email counts, most recently changed first."))
    .output(campaignsOutput).query(({ ctx }) => listCampaigns(ctx.db, ctx.session.user.id)),

  get: protectedProcedure.input(campaignIdInput).query(({ ctx, input }) => current(ctx, input.campaignId)),

  updateSettings: protectedProcedure.input(campaignSettingsInput).mutation(async ({ ctx, input }) => {
    await safely(updateSettings(ctx.db, actorOf(ctx), input));
    return current(ctx, input.campaignId);
  }),

  updateEmail: protectedProcedure.input(draftEmailInput).mutation(async ({ ctx, input }) => {
    await safely(updateDraftEmail(ctx.db, actorOf(ctx), input));
    return current(ctx, input.campaignId);
  }),

  removeEmail: protectedProcedure.input(emailInput).mutation(async ({ ctx, input }) => {
    await safely(removeRecipient(ctx.db, actorOf(ctx), input));
    return current(ctx, input.campaignId);
  }),

  combine: protectedProcedure.input(z.object({ campaignIds: z.array(z.uuid()).min(2).max(50) }).strict())
    .mutation(({ ctx, input }) => safely(combineDrafts(ctx.db, actorOf(ctx), input.campaignIds))),

  deleteDraft: protectedProcedure.input(campaignIdInput).mutation(async ({ ctx, input }) => {
    await safely(deleteDraft(ctx.db, actorOf(ctx), input.campaignId));
    return { deleted: true as const };
  }),

  approve: protectedProcedure.input(approveInput).mutation(async ({ ctx, input }) => {
    await safely(approveCampaign(ctx.db, createGmailProvider(ctx.db), actorOf(ctx), input));
    return current(ctx, input.campaignId);
  }),

  pause: protectedProcedure.input(campaignIdInput).mutation(async ({ ctx, input }) => {
    await safely(pauseByUser(ctx.db, actorOf(ctx), input.campaignId));
    return current(ctx, input.campaignId);
  }),

  resume: protectedProcedure.input(campaignIdInput).mutation(async ({ ctx, input }) => {
    await safely(resumeCampaign(ctx.db, createGmailProvider(ctx.db), actorOf(ctx), input.campaignId));
    return current(ctx, input.campaignId);
  }),

  cancel: protectedProcedure.input(campaignIdInput).mutation(async ({ ctx, input }) => {
    await safely(cancelCampaign(ctx.db, actorOf(ctx), input.campaignId));
    return current(ctx, input.campaignId);
  }),

  resolveUnknown: protectedProcedure.input(emailInput.extend({ sent: z.boolean() }).strict()).mutation(async ({ ctx, input }) => {
    await safely(resolveUnknown(ctx.db, actorOf(ctx), input));
    return current(ctx, input.campaignId);
  }),

  blockRecipient: protectedProcedure.input(campaignIdInput.extend({ contactId: z.uuid() }).strict()).mutation(async ({ ctx, input }) => {
    await safely(blockRecipient(ctx.db, actorOf(ctx), input));
    return current(ctx, input.campaignId);
  }),
});
