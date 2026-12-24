import { z } from "zod";

import { valuesOf } from "./vocabulary";

/** What the person can narrow the list by. Also used in the browser. */
export const jobFilterSchema = z.object({
  text: z.string().max(100).default(""),
  view: z.enum(["all", "saved", "hidden"]).default("all"),
  work_mode: z.enum(valuesOf("work_mode")).nullable().default(null),
  task_family: z.enum(valuesOf("task_family")).nullable().default(null),
  seniority: z.enum(valuesOf("seniority")).nullable().default(null),
  location_market: z.enum(valuesOf("location_market")).nullable().default(null),
  company_type: z.enum(valuesOf("company_type")).nullable().default(null),
  language: z.string().regex(/^[a-z]{2}$/).nullable().default(null),
}).strict();
export type JobFilter = z.output<typeof jobFilterSchema>;
