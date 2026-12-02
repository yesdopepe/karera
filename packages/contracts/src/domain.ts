import { z } from "zod";

import { httpUrlSchema, uuidSchema } from "./common";

export const workflowTypeSchema = z.enum([
  "preference_learning",
  "outreach",
  "application",
]);

export const workflowStatusSchema = z.enum([
  "draft",
  "running",
  "waiting_approval",
  "completed",
  "failed",
  "cancelled",
]);

export const approvalDecisionSchema = z.enum(["approve", "edit", "reject"]);

export const evidenceRefSchema = z.object({
  id: uuidSchema.optional(),
  url: httpUrlSchema,
  title: z.string().trim().min(1),
  fetchedAt: z.iso.datetime(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/i),
  excerpt: z.string().trim().min(1).optional(),
});

export const contactVerificationStatusSchema = z.enum([
  "unverified",
  "verified",
  "risky",
  "invalid",
]);

export const contactCandidateSchema = z.object({
  id: uuidSchema.optional(),
  companyId: uuidSchema,
  name: z.string().trim().min(1),
  title: z.string().trim().min(1).nullable().optional(),
  email: z.email().nullable().optional(),
  profileUrl: httpUrlSchema.nullable().optional(),
  verification: z.object({
    status: contactVerificationStatusSchema,
    confidence: z.number().min(0).max(1).nullable().optional(),
    provider: z.string().trim().min(1),
    checkedAt: z.iso.datetime(),
  }).optional(),
});

export const outreachClaimSchema = z.object({
  text: z.string().trim().min(1),
  kind: z.enum(["company", "candidate"]),
  evidenceIds: z.array(uuidSchema).default([]),
  portfolioRecordIds: z.array(uuidSchema).default([]),
}).superRefine((claim, ctx) => {
  const supportCount = claim.evidenceIds.length + claim.portfolioRecordIds.length;
  if (supportCount < 1) {
    ctx.addIssue({
      code: "custom",
      message: "Every outbound claim must have at least one support reference",
    });
  }
  if (claim.kind === "company" && claim.evidenceIds.length < 1) {
    ctx.addIssue({
      code: "custom",
      message: "Company claims require external evidence",
    });
  }
});

export const outreachDraftSchema = z.object({
  recipient: z.email(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20_000),
  claims: z.array(outreachClaimSchema).min(1),
});

export const candidateProfilePatchSchema = z.object({
  headline: z.string().trim().max(200).nullable().optional(),
  summary: z.string().trim().max(5_000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  profileData: z.record(z.string(), z.unknown()).optional(),
});

export const workflowIdInputSchema = z.object({
  workflowId: uuidSchema,
});

export const approvalDecisionInputSchema = z.object({
  approvalId: uuidSchema,
  decision: approvalDecisionSchema,
  editedPayload: z.record(z.string(), z.unknown()).optional(),
  expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/i),
});

export type WorkflowType = z.infer<typeof workflowTypeSchema>;
export type WorkflowStatus = z.infer<typeof workflowStatusSchema>;
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;
export type ContactCandidate = z.infer<typeof contactCandidateSchema>;
export type OutreachDraft = z.infer<typeof outreachDraftSchema>;
export type CandidateProfilePatch = z.infer<typeof candidateProfilePatchSchema>;
