import type { OpenApiMeta } from "trpc-to-openapi";
import { z } from "zod";

import { activityFilters } from "../account/activity-words";
import { reasons } from "../applications/record";
import { applicationStatus, campaignStatus } from "../db/schema";

/**
 * The part of the API that other programs may rely on. A procedure joins it by
 * naming a path here and an output schema; anything the schema does not list is
 * removed from the response, so an internal column cannot leak into it.
 */
export function restMeta(method: "GET" | "DELETE", path: `/${string}`, tag: string, summary: string, description: string): OpenApiMeta {
  return { openapi: { method, path, tags: [tag], summary, description, protect: path !== "/health", errorResponses: path === "/health" ? [500] : [400, 401, 404, 429, 500] } };
}

const time = z.iso.datetime({ offset: true });

export const healthOutput = z.object({ ok: z.boolean(), service: z.string(), requestId: z.uuid(), timestamp: time });

export const accountOutput = z.object({
  id: z.string(), name: z.string(), email: z.string(), emailVerified: z.boolean(), image: z.string().nullish(),
});

export const activityInput = z.object({
  filter: z.enum(activityFilters).default("all").describe("“left” keeps only what reached someone outside Karera."),
  cursor: z.string().max(100).regex(/^[\d :.+-]{10,40}\|[0-9a-f-]{36}$/, "Use the nextCursor of the page before.").optional(),
  limit: z.number().int().min(1).max(100).default(25),
}).strict();
export const activityOutput = z.object({
  items: z.array(z.object({
    id: z.uuid(), at: time, group: z.enum(["applications", "emails", "research", "account"]), text: z.string(), detail: z.string().nullable(),
    left: z.enum(["yes", "maybe", "no"]).describe("Whether something reached another person or company."),
    attention: z.boolean(), href: z.string().nullable().describe("The page in Karera."),
  })),
  nextCursor: z.string().nullable(),
});

export const sessionsOutput = z.object({
  sessions: z.array(z.object({ id: z.uuid(), current: z.boolean(), device: z.string(), signedInAt: time, lastUsedAt: time, expiresAt: time })),
});
export const sessionInput = z.object({ sessionId: z.uuid() }).strict();
export const removedOutput = z.object({ removed: z.boolean() });

export const applicationsOutput = z.array(z.object({
  id: z.uuid(), company: z.string(), title: z.string(), location: z.string().nullable(), provider: z.enum(["greenhouse", "lever"]),
  status: z.enum(applicationStatus.enumValues), reason: z.enum(reasons).nullable().describe("Why it needs you, or why nothing was sent."),
  missing: z.number().int().describe("Required answers that are still empty."), updatedAt: time, submittedAt: time.nullable(),
}));

export const campaignsOutput = z.array(z.object({
  id: z.uuid(), name: z.string(), status: z.enum(campaignStatus.enumValues), stopReason: z.string().nullable(), updatedAt: z.date(),
  people: z.number().int(), sent: z.number().int(), waiting: z.number().int(), unknown: z.number().int(), notSent: z.number().int(), replied: z.number().int(), bounced: z.number().int(),
  firstRecipient: z.string().nullable(), nextAt: z.date().nullable(),
}));

export const researchOutput = z.array(z.object({
  id: z.uuid(), title: z.string(), roleTitle: z.string().nullable(), status: z.string(), createdAt: time,
}));

const fact = z.string().nullable();
export const jobsOutput = z.object({
  jobs: z.array(z.object({
    id: z.uuid(), title: z.string(), company: z.string(), location: z.string().nullable(), provider: z.enum(["greenhouse", "lever"]), postedAt: time.nullable(),
    active: z.boolean(), mark: z.enum(["saved", "hidden"]).nullable(),
    facts: z.object({ work_mode: fact, task_family: fact, seniority: fact, location_market: fact, company_type: fact }).nullable()
      .describe("Read from the posting. Null when the posting does not say, or has not been read yet."),
    reasons: z.array(z.object({ tone: z.enum(["for", "against"]), text: z.string(), answerId: z.string().nullable() })),
  })),
  nextCursor: z.string().nullable(), total: z.number().int(), unread: z.number().int(), factFilter: z.boolean(),
});
