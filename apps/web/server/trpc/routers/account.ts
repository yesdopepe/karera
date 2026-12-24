import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { readActivity } from "../../account/activity";
import { deleteAccount } from "../../account/delete-account";
import { endSession, listSessions } from "../../account/sessions";
import { accountOutput, activityInput, activityOutput, removedOutput, restMeta, sessionInput, sessionsOutput } from "../../api/rest";
import { auth } from "../../auth";
import { createGmailProvider } from "../../mail/connection";
import { protectedProcedure, router } from "../init";

const refusals = {
  password_required: ["BAD_REQUEST", "Enter your password to delete your account."],
  wrong_password: ["FORBIDDEN", "This password is not correct. Nothing was deleted."],
  sign_in_again: ["PRECONDITION_FAILED", "For your safety, sign out, sign in with Google again and then delete your account. Nothing was deleted."],
  too_many_attempts: ["TOO_MANY_REQUESTS", "Too many wrong passwords. Wait 15 minutes and try again. Nothing was deleted."],
} as const;

export const accountRouter = router({
  me: protectedProcedure
    .meta(restMeta("GET", "/account", "Account", "Read your account", "The signed-in person."))
    .output(accountOutput).query(({ ctx }) => ({
      id: ctx.session.user.id,
      name: ctx.session.user.name,
      email: ctx.session.user.email,
      emailVerified: ctx.session.user.emailVerified,
      image: ctx.session.user.image,
    })),

  activity: protectedProcedure
    .meta(restMeta("GET", "/account/activity", "Account", "List activity", "What Karera did for you and what left it, newest first. Send nextCursor back as cursor for the next page."))
    .input(activityInput).output(activityOutput)
    .query(({ ctx, input }) => readActivity(ctx.db, ctx.session.user.id, { filter: input.filter, before: input.cursor, limit: input.limit })),

  sessions: protectedProcedure
    .meta(restMeta("GET", "/account/sessions", "Account", "List devices", "Devices that are signed in, this one first."))
    .output(sessionsOutput).query(async ({ ctx }) => ({ sessions: await listSessions(ctx.db, ctx.session.user.id, ctx.session.session.id) })),

  endSession: protectedProcedure
    .meta(restMeta("DELETE", "/account/sessions/{sessionId}", "Account", "Sign out a device", "Ends one session at once."))
    .input(sessionInput).output(removedOutput).mutation(async ({ ctx, input }) => {
      if (!await endSession(ctx.db, ctx.session.user.id, input.sessionId, ctx.requestId)) {
        throw new TRPCError({ code: "NOT_FOUND", message: "This device is already signed out." });
      }
      return { removed: true };
    }),

  delete: protectedProcedure
    .input(z.object({ password: z.string().max(128).optional(), confirm: z.literal(true) }).strict())
    .mutation(async ({ ctx, input }) => {
      const result = await deleteAccount({
        db: ctx.db, mail: createGmailProvider(ctx.db), verifyPassword: async (given) => (await auth.$context).password.verify(given),
      }, { userId: ctx.session.user.id, signedInAt: ctx.session.session.createdAt, password: input.password });
      if (result.status !== "deleted") {
        const [code, message] = refusals[result.status];
        throw new TRPCError({ code, message });
      }
      return { googleAccess: result.googleAccess };
    }),
});
