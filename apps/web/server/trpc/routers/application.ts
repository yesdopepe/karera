import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { applicationsOutput, restMeta } from "../../api/rest";
import { submitEnabled } from "../../applications/approval";
import { parsePostingUrl, postingFromJob, readPosting } from "../../applications/posting";
import {
  ApplicationStoreError, approveApplication, cancelApplication, recordOwnSubmission, saveAndPrepare, startApplication, withdrawApproval, type StoreErrorCode,
} from "../../applications/store";
import { applicationList, applicationView } from "../../applications/view";
import type { Database } from "../../db/client";
import { jobs, savedAnswers } from "../../db/schema";
import { claimUsage } from "../../llm/usage";
import { SafeFetchError, safeFetch } from "../../security/safe-fetch";
import { protectedProcedure, router } from "../init";

const codes: Record<StoreErrorCode, TRPCError["code"]> = {
  not_found: "NOT_FOUND", changed: "CONFLICT", busy: "CONFLICT", already_applied: "CONFLICT", invalid: "BAD_REQUEST", not_ready: "PRECONDITION_FAILED",
};

/** Store errors carry a sentence written for the person. Anything else stays an internal error. */
async function translated<T>(work: Promise<T>): Promise<T> {
  try { return await work; } catch (error) {
    if (error instanceof ApplicationStoreError) throw new TRPCError({ code: codes[error.code], message: error.message });
    throw error;
  }
}

// Each visit opens the employer's page, so keep the rate a person could have.
async function claimVisit(db: Database, userId: string) {
  if (!await claimUsage(db, userId, { purpose: "application-prepare", limit: 60, windowSeconds: 86_400 })) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "You reached today's limit for preparing applications. Try again tomorrow." });
  }
}

const byId = z.object({ id: z.uuid() }).strict();
const answerValue = z.union([z.string().max(10_000), z.array(z.string().min(1).max(1_000)).max(100)]);

export const applicationRouter = router({
  list: protectedProcedure
    .meta(restMeta("GET", "/applications", "Applications", "List applications", "Every application, with what it still needs from you."))
    .output(applicationsOutput).query(({ ctx }) => applicationList(ctx.db, ctx.session.user.id)),

  get: protectedProcedure.input(byId).query(({ ctx, input }) => translated(applicationView(ctx.db, ctx.session.user.id, input.id))),

  start: protectedProcedure
    .input(z.object({ url: z.string().min(1).max(2_048).optional(), jobId: z.uuid().optional(), draftWithAi: z.boolean() }).strict()
      .refine(({ url, jobId }) => Boolean(url) !== Boolean(jobId), "Send a link or a job"))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      let posting = input.url ? parsePostingUrl(input.url) : null;
      if (input.jobId) {
        const [job] = await ctx.db.select({ source: jobs.source, sourceJobId: jobs.sourceJobId, canonicalUrl: jobs.canonicalUrl }).from(jobs).where(eq(jobs.id, input.jobId)).limit(1);
        posting = job ? postingFromJob(job) : null;
      }
      if (!posting) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Use the link of one job on job-boards.greenhouse.io, boards.greenhouse.io, jobs.lever.co or jobs.eu.lever.co." });
      }
      await claimVisit(ctx.db, userId);
      const details = await readPosting(posting, safeFetch).catch((error: unknown) => {
        if (error instanceof SafeFetchError && (error.status === 404 || error.status === 410)) return null;
        throw new TRPCError({ code: "BAD_GATEWAY", message: "The job site did not answer. Nothing was started. Try again in a moment." });
      });
      if (!details) throw new TRPCError({ code: "NOT_FOUND", message: "This job is no longer open, or the link is wrong." });
      const id = await translated(startApplication(ctx.db, userId, { posting, details, draftWithAi: input.draftWithAi, requestId: ctx.requestId }));
      return { id };
    }),

  save: protectedProcedure
    .input(z.object({
      id: z.uuid(), draftWithAi: z.boolean().optional(),
      changes: z.array(z.object({ key: z.string().min(1).max(500), value: answerValue, remember: z.boolean() }).strict()).max(200),
    }).strict())
    .mutation(async ({ ctx, input }) => {
      await claimVisit(ctx.db, ctx.session.user.id);
      await translated(saveAndPrepare(ctx.db, ctx.session.user.id, input.id, { changes: input.changes, draftWithAi: input.draftWithAi, requestId: ctx.requestId }));
    }),

  approve: protectedProcedure
    .input(z.object({ id: z.uuid(), expectedHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict())
    .mutation(async ({ ctx, input }) => {
      if (!submitEnabled()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Submitting is switched off on this server. Nothing was sent." });
      await translated(approveApplication(ctx.db, ctx.session.user.id, input.id, { expectedHash: input.expectedHash, requestId: ctx.requestId }));
    }),

  withdraw: protectedProcedure.input(byId).mutation(({ ctx, input }) => translated(withdrawApproval(ctx.db, ctx.session.user.id, input.id, ctx.requestId))),
  cancel: protectedProcedure.input(byId).mutation(({ ctx, input }) => translated(cancelApplication(ctx.db, ctx.session.user.id, input.id, ctx.requestId))),
  reportOutcome: protectedProcedure.input(z.object({ id: z.uuid(), submitted: z.boolean() }).strict())
    .mutation(({ ctx, input }) => translated(recordOwnSubmission(ctx.db, ctx.session.user.id, input.id, input.submitted, ctx.requestId))),

  savedAnswers: protectedProcedure.query(({ ctx }) => ctx.db.select({
    id: savedAnswers.id, question: savedAnswers.question, answer: savedAnswers.answer, company: savedAnswers.company, approvedAt: savedAnswers.approvedAt,
  }).from(savedAnswers).where(eq(savedAnswers.userId, ctx.session.user.id)).orderBy(desc(savedAnswers.approvedAt), desc(savedAnswers.id)).limit(500)),

  forgetAnswer: protectedProcedure.input(byId).mutation(async ({ ctx, input }) => {
    const removed = await ctx.db.delete(savedAnswers).where(and(eq(savedAnswers.id, input.id), eq(savedAnswers.userId, ctx.session.user.id))).returning({ id: savedAnswers.id });
    if (!removed.length) throw new TRPCError({ code: "NOT_FOUND", message: "This saved answer was already removed." });
  }),
});
