import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { candidateProfiles } from "@/server/db/schema";

import { protectedProcedure, router } from "../init";

const profilePatchSchema = z.object({
  headline: z.string().trim().max(200).nullable().optional(),
  summary: z.string().trim().max(5000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  profileData: z.record(z.string(), z.unknown()).optional(),
}).strict();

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
      const [existing] = await ctx.db
        .select()
        .from(candidateProfiles)
        .where(eq(candidateProfiles.userId, ctx.session.user.id))
        .limit(1);

      if (!existing) {
        const [created] = await ctx.db
          .insert(candidateProfiles)
          .values({
            userId: ctx.session.user.id,
            headline: input.headline ?? null,
            summary: input.summary ?? null,
            location: input.location ?? null,
            profileData: input.profileData ?? {},
          })
          .returning();

        return created;
      }

      const updates: Partial<typeof candidateProfiles.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (input.headline !== undefined) updates.headline = input.headline;
      if (input.summary !== undefined) updates.summary = input.summary;
      if (input.location !== undefined) updates.location = input.location;
      if (input.profileData !== undefined) updates.profileData = input.profileData;

      const [updated] = await ctx.db
        .update(candidateProfiles)
        .set(updates)
        .where(eq(candidateProfiles.userId, ctx.session.user.id))
        .returning();

      if (!updated) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      }

      return updated;
    }),

  deleteCareerData: protectedProcedure
    .input(z.object({ confirmation: z.literal("DELETE_PROFILE") }).strict())
    .mutation(async ({ ctx }) => {
      const deleted = await ctx.db
        .delete(candidateProfiles)
        .where(eq(candidateProfiles.userId, ctx.session.user.id))
        .returning({ id: candidateProfiles.id });

      return { deleted: deleted.length > 0 };
    }),
});
