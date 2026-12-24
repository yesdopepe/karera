import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { researchOutput, restMeta } from "../../api/rest";
import type { Database } from "../../db/client";
import { LlmError } from "../../llm/client";
import { testAddress } from "../../campaigns/eligibility";
import { saveContacts, verifyContact } from "../../research/contacts";
import { DraftError, draftOptions } from "../../research/draft";
import { createDraft, editDraft, saveToCampaign } from "../../research/drafts";
import { findJob, savedJobs, searchJobs } from "../../research/evidence-store";
import { factInput } from "../../research/fact-rules";
import { addFact, removeFact } from "../../research/facts";
import { HunterError, hunterFor } from "../../research/hunter";
import { businessAddress } from "../../research/official-contacts";
import { draftErrors, draftProblems, hunterProblems, modelProblems, startProblems } from "../../research/problems";
import {
  draftCampaigns, listResearch, ownResearch, removeResearch, researchLlm, startResearch, unsavedDrafts, viewResearch,
} from "../../research/research";
import { protectedProcedure, router } from "../init";

const fail = ([code, message]: (typeof startProblems)[keyof typeof startProblems]) => new TRPCError({ code, message });
const missing = () => new TRPCError({ code: "NOT_FOUND", message: "This research no longer exists." });

async function explained<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof LlmError) throw fail(modelProblems[error.code]);
    if (error instanceof DraftError) throw fail(draftErrors[error.code]);
    if (error instanceof HunterError) throw fail(hunterProblems[error.code]);
    throw error;
  }
}

/** Every change returns the research as it is now, so the page never guesses. */
async function current(db: Database, userId: string, researchId: string) {
  const view = await viewResearch(db, userId, researchId);
  if (!view) throw missing();
  return view;
}

async function readyCompany(db: Database, userId: string, researchId: string) {
  const row = await ownResearch(db, userId, researchId);
  if (!row) throw missing();
  if (row.research.status !== "ready" || !row.research.companyId || !row.host) throw fail(draftProblems.not_ready);
  return { companyId: row.research.companyId, host: row.host };
}

const researchId = z.object({ researchId: z.uuid() }).strict();
const contactInput = researchId.extend({ contactId: z.uuid() }).strict();
const oneLine = (max: number) => z.string().trim().max(max).refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value), "Use one line.");
const draftId = researchId.extend({ draftId: z.uuid(), revision: z.uuid() }).strict();

export const outreachRouter = router({
  list: protectedProcedure
    .meta(restMeta("GET", "/research", "Research", "List researched companies", "The ten most recent companies."))
    .output(researchOutput).query(({ ctx }) => listResearch(ctx.db, ctx.session.user.id)),

  get: protectedProcedure.input(researchId).query(({ ctx, input }) => current(ctx.db, ctx.session.user.id, input.researchId)),

  jobs: protectedProcedure.input(z.object({ query: z.string().trim().max(100) }).strict()).query(({ ctx, input }) =>
    input.query ? searchJobs(ctx.db, input.query) : savedJobs(ctx.db, ctx.session.user.id)),

  job: protectedProcedure.input(z.object({ jobId: z.uuid() }).strict()).query(({ ctx, input }) => findJob(ctx.db, input.jobId)),

  start: protectedProcedure.input(z.object({
    website: z.string().trim().min(1, "Enter a company website.").max(300), jobId: z.uuid().optional(), roleTitle: oneLine(120).optional(),
  }).strict()).mutation(async ({ ctx, input }) => {
    const result = await startResearch(ctx.db, ctx.session.user.id, input);
    if (!result.ok) throw fail(startProblems[result.problem]);
    return { researchId: result.researchId };
  }),

  remove: protectedProcedure.input(researchId).mutation(async ({ ctx, input }) => {
    if (!await removeResearch(ctx.db, ctx.session.user.id, input.researchId)) throw missing();
    return { removed: true };
  }),

  findContacts: protectedProcedure.input(researchId).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const { companyId, host } = await readyCompany(ctx.db, userId, input.researchId);
    const found = await explained(hunterFor(ctx.db, userId).search(host));
    await saveContacts(ctx.db, { userId, companyId }, found);
    return { found: found.length, research: await current(ctx.db, userId, input.researchId) };
  }),

  addContact: protectedProcedure.input(researchId.extend({
    email: z.string().trim().max(254), name: oneLine(120).min(1, "Enter a name."), title: oneLine(120).optional(),
  }).strict()).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const { companyId } = await readyCompany(ctx.db, userId, input.researchId);
    const forTests = testAddress(input.email);
    const email = forTests ?? businessAddress(input.email);
    if (!email) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a work address. Personal mail services such as Gmail are not accepted." });
    await saveContacts(ctx.db, { userId, companyId },
      [{ name: input.name, title: input.title || null, email, source: "user", sourceUrl: null, confidence: null, forTests: Boolean(forTests) }]);
    return current(ctx.db, userId, input.researchId);
  }),

  verifyContact: protectedProcedure.input(contactInput).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    await readyCompany(ctx.db, userId, input.researchId);
    const result = await explained(verifyContact(ctx.db, hunterFor(ctx.db, userId), userId, input.contactId));
    if (!result) throw fail(draftProblems.not_found);
    return { result, research: await current(ctx.db, userId, input.researchId) };
  }),

  addFact: protectedProcedure.input(researchId.extend(factInput.shape).strict()).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    if (!await ownResearch(ctx.db, userId, input.researchId)) throw missing();
    if (!await addFact(ctx.db, userId, input.text)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "You have saved the maximum number of facts. Remove one first." });
    }
    return current(ctx.db, userId, input.researchId);
  }),

  removeFact: protectedProcedure.input(researchId.extend({ factId: z.uuid() }).strict()).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    if (!await removeFact(ctx.db, userId, input.factId)) throw new TRPCError({ code: "NOT_FOUND", message: "This fact was already removed." });
    return current(ctx.db, userId, input.researchId);
  }),

  createDraft: protectedProcedure.input(contactInput.extend({ options: draftOptions }).strict()).mutation(async ({ ctx, input }) => {
    const { id, name } = ctx.session.user;
    const result = await explained(createDraft(ctx.db, researchLlm(ctx.db, id), { id, name }, input));
    if (!result.ok) throw fail(draftProblems[result.problem]);
    return current(ctx.db, id, input.researchId);
  }),

  updateDraft: protectedProcedure.input(draftId.extend({
    subject: oneLine(200).min(1, "Write a subject."), body: z.string().trim().min(1, "Write the email.").max(6_000),
  }).strict()).mutation(async ({ ctx, input }) => {
    const { id, name } = ctx.session.user;
    const result = await explained(editDraft(ctx.db, researchLlm(ctx.db, id), { id, name }, input));
    if (!result.ok) throw fail(draftProblems[result.problem]);
    return current(ctx.db, id, input.researchId);
  }),

  campaigns: protectedProcedure.query(({ ctx }) => draftCampaigns(ctx.db, ctx.session.user.id)),

  saveDraft: protectedProcedure.input(draftId.extend({
    campaign: z.union([z.object({ id: z.uuid() }).strict(), z.object({ name: oneLine(120).min(1, "Name the campaign.") }).strict()]),
  }).strict()).mutation(async ({ ctx, input }) => {
    const result = await saveToCampaign(ctx.db, ctx.session.user.id, input);
    if (!result.ok) throw fail(draftProblems[result.problem]);
    return result.value;
  }),

  pending: protectedProcedure.query(({ ctx }) => unsavedDrafts(ctx.db, ctx.session.user.id)),
});
