import { z } from "zod";

export const uuidSchema = z.uuid();
export const nonEmptyStringSchema = z.string().trim().min(1);
export const httpUrlSchema = z.url().refine(
  (value) => value.startsWith("https://") || value.startsWith("http://localhost"),
  "URL must use HTTPS outside localhost",
);

export const cursorPageInputSchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).default(25),
});

export const apiErrorCodeSchema = z.enum([
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "RATE_LIMITED",
  "VALIDATION_FAILED",
  "INTERNAL_ERROR",
  "UPSTREAM_ERROR",
]);

export const apiErrorSchema = z.object({
  code: apiErrorCodeSchema,
  message: z.string(),
  requestId: z.string().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type ApiError = z.infer<typeof apiErrorSchema>;
export type CursorPageInput = z.infer<typeof cursorPageInputSchema>;
