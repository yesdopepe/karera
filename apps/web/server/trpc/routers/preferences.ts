import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { LlmError } from "../../llm/client";
import { answerSchema, statementSchema } from "../../preferences/evidence";
import { answerQuestion, changeAnswer, getPreferences, nextQuestion, readText, removeAnswer, saveText } from "../../preferences/learn";
import { PreferenceError } from "../../preferences/store";
import { protectedProcedure, router } from "../init";

const problems = {
  outdated: ["CONFLICT", "This question changed in another tab. The latest one is shown now."],
  not_found: ["NOT_FOUND", "This answer was already removed."],
  too_many: ["PRECONDITION_FAILED", "You have answered 60 questions, which is the most Karera keeps. Remove one to add another."],
} as const;

async function explained<T>(work: Promise<T>): Promise<T> {
  try { return await work; } catch (error) {
    if (error instanceof PreferenceError) {
      const [code, message] = problems[error.code];
      throw new TRPCError({ code, message });
    }
    throw error;
  }
}

const questionId = z.string().min(1).max(200);
const text = z.string().trim().min(3).max(1_000);
const statements = z.array(statementSchema).min(1).max(10);

export const preferencesRouter = router({
  get: protectedProcedure.query(({ ctx }) => getPreferences(ctx.db, ctx.session.user.id)),
  /** A mutation, because it can spend model budget and stores the question. */
  next: protectedProcedure.input(z.object({ more: z.boolean().default(false) }).strict())
    .mutation(({ ctx, input }) => nextQuestion(ctx.db, ctx.session.user.id, input)),
  answer: protectedProcedure.input(z.object({ questionId, answer: answerSchema }).strict())
    .mutation(({ ctx, input }) => explained(answerQuestion(ctx.db, ctx.session.user.id, input))),
  readText: protectedProcedure.input(z.object({ text, questionId: questionId.nullable() }).strict()).mutation(async ({ ctx, input }) => {
    try {
      return { status: "ok" as const, ...await readText(ctx.db, ctx.session.user.id, input) };
    } catch (error) {
      // The person can still pick the preferences by hand, so this is an answer and not a failure.
      if (error instanceof LlmError) return { status: "unavailable" as const, reason: error.code };
      throw error;
    }
  }),
  saveText: protectedProcedure.input(z.object({ text, statements, questionId: questionId.nullable() }).strict())
    .mutation(({ ctx, input }) => explained(saveText(ctx.db, ctx.session.user.id, input))),
  change: protectedProcedure.input(z.union([
    z.object({ id: z.uuid(), answer: answerSchema }).strict(), z.object({ id: z.uuid(), statements }).strict(),
  ])).mutation(({ ctx, input }) => explained(changeAnswer(ctx.db, ctx.session.user.id, input))),
  remove: protectedProcedure.input(z.object({ id: z.uuid() }).strict())
    .mutation(({ ctx, input }) => explained(removeAnswer(ctx.db, ctx.session.user.id, input.id))),
});
