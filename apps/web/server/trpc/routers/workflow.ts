import { TRPCError } from "@trpc/server";
import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import { auditEvents, workflows } from "@/server/db/schema";

import { protectedProcedure, router } from "../init";

const workflowTypeSchema = z.enum([
  "preference_learning",
  "outreach",
  "application",
]);

const workflowIdSchema = z.object({
  workflowId: z.uuid(),
}).strict();

export const workflowRouter = router({
  create: protectedProcedure
    .input(z.object({
      type: workflowTypeSchema,
      initialState: z.record(z.string(), z.unknown()).default({}),
    }).strict())
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(async (tx) => {
        const [workflow] = await tx
          .insert(workflows)
          .values({
            userId: ctx.session.user.id,
            type: input.type,
            status: "draft",
            state: input.initialState,
          })
          .returning();

        if (!workflow) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        }

        await tx.insert(auditEvents).values({
          userId: ctx.session.user.id,
          workflowId: workflow.id,
          requestId: ctx.requestId,
          eventType: "workflow.created",
          outcome: "success",
          metadata: { type: workflow.type },
        });

        return workflow;
      });
    }),

  list: protectedProcedure
    .input(z.object({
      limit: z.number().int().min(1).max(100).default(25),
      type: workflowTypeSchema.optional(),
    }).strict().default({ limit: 25 }))
    .query(async ({ ctx, input }) => {
      const filters = [eq(workflows.userId, ctx.session.user.id)];
      if (input.type) {
        filters.push(eq(workflows.type, input.type));
      }

      return ctx.db
        .select()
        .from(workflows)
        .where(and(...filters))
        .orderBy(desc(workflows.createdAt))
        .limit(input.limit);
    }),

  get: protectedProcedure
    .input(workflowIdSchema)
    .query(async ({ ctx, input }) => {
      const [workflow] = await ctx.db
        .select()
        .from(workflows)
        .where(and(
          eq(workflows.id, input.workflowId),
          eq(workflows.userId, ctx.session.user.id),
        ))
        .limit(1);

      if (!workflow) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Workflow not found" });
      }

      return workflow;
    }),

  cancel: protectedProcedure
    .input(workflowIdSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(workflows)
          .set({
            status: "cancelled",
            updatedAt: new Date(),
            version: sql`${workflows.version} + 1`,
          })
          .where(and(
            eq(workflows.id, input.workflowId),
            eq(workflows.userId, ctx.session.user.id),
            notInArray(workflows.status, ["completed", "cancelled"]),
          ))
          .returning();

        if (!updated) {
          const [existing] = await tx
            .select({ id: workflows.id, status: workflows.status })
            .from(workflows)
            .where(and(
              eq(workflows.id, input.workflowId),
              eq(workflows.userId, ctx.session.user.id),
            ))
            .limit(1);

          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Workflow not found" });
          }

          throw new TRPCError({
            code: "CONFLICT",
            message: "Workflow cannot be cancelled from its current state",
          });
        }

        await tx.insert(auditEvents).values({
          userId: ctx.session.user.id,
          workflowId: updated.id,
          requestId: ctx.requestId,
          eventType: "workflow.cancelled",
          outcome: "success",
          metadata: {},
        });

        return updated;
      });
    }),
});
