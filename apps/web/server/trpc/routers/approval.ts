import { randomUUID } from "node:crypto";

import { approvalDecisionInputSchema } from "@karera/contracts";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, exists, gt, inArray, isNull, notInArray, or } from "drizzle-orm";
import { z } from "zod";

import { approvals, auditEvents, workflows } from "@/server/db/schema";
import { applicationSubmitAction } from "@/server/applications/approval";
import { pilotAction } from "@/server/outreach/pilot";
import { hashPayload } from "@/server/security/payload-hash";

import { gmailControlledPurpose } from "../../outreach/approval-purpose";
import { protectedProcedure, router } from "../init";

// A pending row is actionable only in an active workflow and in its own
// decision channel. Retired workflow states never reopen an approval.
const activeWorkflowStatuses = ["draft", "running", "waiting_approval"] as const;
const specializedActions: string[] = [pilotAction, gmailControlledPurpose, applicationSubmitAction];

const decisionSchema = approvalDecisionInputSchema.strict().superRefine((value, ctx) => {
  if (value.decision === "edit" && !value.editedPayload) {
    ctx.addIssue({
      code: "custom",
      path: ["editedPayload"],
      message: "editedPayload is required when decision is edit",
    });
  }

  if (value.decision !== "edit" && value.editedPayload) {
    ctx.addIssue({
      code: "custom",
      path: ["editedPayload"],
      message: "editedPayload is only allowed for edit decisions",
    });
  }
});

export const approvalRouter = router({
  pending: protectedProcedure
    .input(z.object({
      limit: z.number().int().min(1).max(100).default(25),
    }).strict().default({ limit: 25 }))
    .query(({ ctx, input }) =>
      ctx.db
        .select()
        .from(approvals)
        .where(and(
          eq(approvals.userId, ctx.session.user.id),
          eq(approvals.status, "pending"),
          notInArray(approvals.actionType, specializedActions),
          or(isNull(approvals.expiresAt), gt(approvals.expiresAt, new Date())),
          exists(ctx.db
            .select({ id: workflows.id })
            .from(workflows)
            .where(and(
              eq(workflows.id, approvals.workflowId),
              eq(workflows.userId, ctx.session.user.id),
              inArray(workflows.status, activeWorkflowStatuses),
            ))),
        ))
        .orderBy(desc(approvals.createdAt))
        .limit(input.limit)
    ),

  decide: protectedProcedure
    .input(decisionSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await ctx.db.transaction(async (tx) => {
        const userId = ctx.session.user.id;
        const scope = and(eq(approvals.id, input.approvalId), eq(approvals.userId, userId));
        const [reference] = await tx.select({ workflowId: approvals.workflowId }).from(approvals).where(scope);
        if (!reference) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Approval not found" });
        }

        // Lock in workflow-then-approval order, like the outreach review.
        // Use the current approval row after locking, not the lookup snapshot.
        const [workflow] = await tx
          .select({ status: workflows.status })
          .from(workflows)
          .where(and(
            eq(workflows.id, reference.workflowId),
            eq(workflows.userId, userId),
            inArray(workflows.status, activeWorkflowStatuses),
          ))
          .for("update");

        if (!workflow) {
          throw new TRPCError({ code: "CONFLICT", message: "Approval workflow is not active" });
        }

        const [current] = await tx.select().from(approvals)
          .where(and(scope, eq(approvals.workflowId, reference.workflowId))).for("update");
        if (!current) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Approval not found" });
        }

        if (specializedActions.includes(current.actionType)) {
          throw new TRPCError({ code: "CONFLICT", message: current.actionType === pilotAction
            ? "Use the outreach review to decide this draft" : "This approval cannot be decided here" });
        }

        if (current.status !== "pending") {
          throw new TRPCError({ code: "CONFLICT", message: "Approval is already decided" });
        }

        const storedPayloadHash = current.payloadHash.toLowerCase();
        const actualPayloadHash = hashPayload(current.payload).toLowerCase();

        if (storedPayloadHash !== actualPayloadHash) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Approval payload integrity check failed",
          });
        }

        if (storedPayloadHash !== input.expectedPayloadHash.toLowerCase()) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Approval payload changed; refresh before deciding",
          });
        }

        if (current.expiresAt && current.expiresAt.getTime() <= Date.now()) {
          const [expired] = await tx
            .update(approvals)
            .set({ status: "expired", updatedAt: new Date() })
            .where(and(
              eq(approvals.id, current.id),
              eq(approvals.status, "pending"),
            ))
            .returning({ id: approvals.id });

          if (!expired) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Approval changed concurrently",
            });
          }

          return { status: "expired" as const };
        }

        if (input.decision === "edit") {
          const replacementId = randomUUID();
          const editedPayload = input.editedPayload as Record<string, unknown>;
          const replacementHash = hashPayload(editedPayload);

          const [edited] = await tx
            .update(approvals)
            .set({
              status: "edited",
              decisionPayload: {
                decision: "edit",
                replacementApprovalId: replacementId,
              },
              decidedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(and(
              eq(approvals.id, current.id),
              eq(approvals.status, "pending"),
            ))
            .returning({ id: approvals.id });

          if (!edited) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Approval changed concurrently",
            });
          }

          const [replacement] = await tx
            .insert(approvals)
            .values({
              id: replacementId,
              workflowId: current.workflowId,
              userId: current.userId,
              actionType: current.actionType,
              status: "pending",
              payloadHash: replacementHash,
              payload: editedPayload,
              expiresAt: current.expiresAt,
            })
            .returning();

          await tx.insert(auditEvents).values({
            userId: ctx.session.user.id,
            workflowId: current.workflowId,
            requestId: ctx.requestId,
            eventType: "approval.edited",
            outcome: "success",
            metadata: {
              approvalId: current.id,
              replacementApprovalId: replacementId,
            },
          });

          return {
            status: "edited" as const,
            approval: replacement,
          };
        }

        const nextStatus = input.decision === "approve" ? "approved" : "rejected";

        const [updated] = await tx
          .update(approvals)
          .set({
            status: nextStatus,
            decisionPayload: { decision: input.decision },
            decidedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(and(
            eq(approvals.id, current.id),
            eq(approvals.status, "pending"),
          ))
          .returning();

        if (!updated) {
          throw new TRPCError({ code: "CONFLICT", message: "Approval changed concurrently" });
        }

        await tx.insert(auditEvents).values({
          userId: ctx.session.user.id,
          workflowId: current.workflowId,
          requestId: ctx.requestId,
          eventType: "approval." + nextStatus,
          outcome: "success",
          metadata: { approvalId: current.id },
        });

        return {
          status: nextStatus,
          approval: updated,
        };
      });

      // Throw only after the transaction commits the expiration.
      if (result.status === "expired") {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Approval has expired" });
      }
      return result;
    }),
});
