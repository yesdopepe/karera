import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { jobsOutput, restMeta } from "../../api/rest";
import { addBoard, BoardError, jobSources, profileFit } from "../../jobs/overview";
import { jobListInput, listJobs, markJob, readJob } from "../../jobs/search";
import { protectedProcedure, router } from "../init";

const boardProblems = {
  bad_link: ["BAD_REQUEST", "Paste a link to a Greenhouse or Lever job board, such as https://jobs.lever.co/company."],
  not_found: ["NOT_FOUND", "There is no public job board at this link. Check the company name in it."],
  empty: ["PRECONDITION_FAILED", "This board has no open jobs right now, so it was not added."],
  unavailable: ["PRECONDITION_FAILED", "This board could not be read just now. Try again in a few minutes."],
  limit_reached: ["TOO_MANY_REQUESTS", "You added many boards in the last hour. Try again later."],
} as const;

const jobId = z.uuid();
const missing = () => new TRPCError({ code: "NOT_FOUND", message: "This job was not found." });

export const jobsRouter = router({
  list: protectedProcedure
    .meta(restMeta("GET", "/jobs", "Jobs", "List ranked jobs", "Open jobs in your order, with the reasons for each place. Send nextCursor back as cursor for the next page."))
    .input(jobListInput).output(jobsOutput).query(({ ctx, input }) => listJobs(ctx.db, ctx.session.user.id, input)),
  get: protectedProcedure.input(z.object({ jobId }).strict()).query(async ({ ctx, input }) => {
    const job = await readJob(ctx.db, ctx.session.user.id, input.jobId);
    if (!job) throw missing();
    return job;
  }),
  sources: protectedProcedure.query(({ ctx }) => jobSources(ctx.db, ctx.session.user.id)),
  profileFit: protectedProcedure.query(({ ctx }) => profileFit(ctx.db, ctx.session.user.id)),
  mark: protectedProcedure.input(z.object({ jobId, mark: z.enum(["saved", "hidden"]).nullable() }).strict()).mutation(async ({ ctx, input }) => {
    if (!await markJob(ctx.db, ctx.session.user.id, input.jobId, input.mark)) throw missing();
    return { mark: input.mark };
  }),
  addBoard: protectedProcedure.input(z.object({ link: z.string().max(500) }).strict()).mutation(async ({ ctx, input }) => {
    try {
      return await addBoard(ctx.db, ctx.session.user.id, input.link);
    } catch (error) {
      if (!(error instanceof BoardError)) throw error;
      const [code, message] = boardProblems[error.code];
      throw new TRPCError({ code, message });
    }
  }),
});
