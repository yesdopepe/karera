import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { candidateProfiles } from "@/server/db/schema";

import { protectedProcedure, router } from "../init";
import { upsertCandidateProfile } from "./profile-persistence";

const profilePatchSchema = z.object({
  headline: z.string().trim().max(200).nullable().optional(),
  summary: z.string().trim().max(5000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  profileData: z.record(z.string(), z.unknown()).optional(),
}).strict();

// This does not delete the account, workflows, or arbitrary career-related data.
const deleteProfileProcedure = protectedProcedure
  .input(z.object({ confirmation: z.literal("DELETE_PROFILE") }).strict())
  .mutation(async ({ ctx }) => {
    const deleted = await ctx.db
      .delete(candidateProfiles)
      .where(eq(candidateProfiles.userId, ctx.session.user.id))
      .returning({ id: candidateProfiles.id });

    return { deleted: deleted.length > 0 };
  });

export const profileRouter = router({
  get: protectedProcedure.query(async ({ ctx }) => {
    const [profile] = await ctx.db
      .select()
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, ctx.session.user.id))
      .limit(1);

    return profile ?? null;
  }),

  upsert: protectedProcedure
    .input(profilePatchSchema)
    .mutation(async ({ ctx, input }) => {
      const [updated] = await upsertCandidateProfile(ctx.db, ctx.session.user.id, input);

      if (!updated) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      }

      return updated;
    }),

  deleteProfile: deleteProfileProcedure,
  /** @deprecated Deletes only the candidate profile and its dependent rows. Use deleteProfile. */
  deleteCareerData: deleteProfileProcedure,
});
