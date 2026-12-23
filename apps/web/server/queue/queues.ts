import { z } from "zod";

/**
 * Every background job. Payloads carry ids only: a worker reloads the row under
 * a lock and rechecks approval, so a stale or duplicated job does nothing.
 */
export const queues = {
  // One email. No retry: after a claim, a failed call may still have been sent.
  "outreach.send": { payload: z.object({ messageId: z.uuid() }).strict(), options: { retryLimit: 0, expireInSeconds: 120 } },
  // Finds replies and bounces for active campaigns and cancels follow-ups.
  "outreach.sync": { payload: z.object({}).strict(), options: { retryLimit: 0, expireInSeconds: 240 } },
  // Fills an employer form and stops. Changes nothing outside Karera. The person can start it again.
  "application.prepare": { payload: z.object({ applicationId: z.uuid() }).strict(), options: { retryLimit: 0, expireInSeconds: 420 } },
  // Finds replies and bounces for active campaigns and cancels follow-ups. Only
  // one runs at a time, so a crashed one must expire well within five minutes.
  "outreach.sync": { payload: z.object({}).strict(), options: { retryLimit: 0, expireInSeconds: 120 } },
  // One approved employer form. No retry, for the same reason as sending.
  "application.submit": { payload: z.object({ applicationId: z.uuid() }).strict(), options: { retryLimit: 0, expireInSeconds: 420 } },
  // Reads a company's public pages. A failure is shown to the person, who may retry.
  "research.company": { payload: z.object({ researchId: z.uuid() }).strict(), options: { retryLimit: 0, expireInSeconds: 300 } },
  "jobs.ingest": { payload: z.object({}).strict(), options: { retryLimit: 3, retryBackoff: true, expireInSeconds: 900 } },
  // Embeds new jobs, refreshes profile matches and reads job facts within a daily cap.
  "jobs.enrich": { payload: z.object({}).strict(), options: { retryLimit: 1, retryBackoff: true, expireInSeconds: 900 } },
  // Compares one approved profile with the open jobs after the profile changed.
  "jobs.match": { payload: z.object({ profileId: z.uuid() }).strict(), options: { retryLimit: 2, retryBackoff: true, expireInSeconds: 300 } },
  // Deletes contacts and other personal data past their retention date.
  "privacy.purge": { payload: z.object({}).strict(), options: { retryLimit: 3, retryBackoff: true, expireInSeconds: 300 } },
} as const satisfies Record<string, { payload: z.ZodType; options: { retryLimit: number; retryBackoff?: boolean; expireInSeconds: number } }>;

export type QueueName = keyof typeof queues;
export type QueuePayload<N extends QueueName> = z.infer<(typeof queues)[N]["payload"]>;

export const schedules = [
  { queue: "outreach.sync", cron: "* * * * *" },
  { queue: "jobs.ingest", cron: "15 */6 * * *" },
  { queue: "jobs.enrich", cron: "*/10 * * * *" },
  { queue: "privacy.purge", cron: "30 3 * * *" },
] as const satisfies readonly { queue: QueueName; cron: string }[];
