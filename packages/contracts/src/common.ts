import { z } from "zod";

export const uuidSchema = z.uuid();
export const nonEmptyStringSchema = z.string().trim().min(1);
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

// This is a URL-format check, not permission for a server to fetch the URL.
export const httpUrlSchema = z.url().refine((value) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.username || url.password) return false;

  return url.protocol === "https:" ||
    (url.protocol === "http:" && loopbackHosts.has(url.hostname));
}, "URL must use HTTPS outside loopback and must not include credentials");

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
