import { z } from "zod";

const scalar = (max: number) => z.string().trim().min(1).max(max).refine(
  (value) => !/[\x00-\x1f\x7f]/u.test(value) && !/[^\s@]+@[^\s@]+/u.test(value),
  "Use one line without an email address.",
);
export const campaignPlanInput = z.object({
  name: scalar(80),
  audience: scalar(160),
  days: z.array(z.number().int().min(2).max(30)).max(2),
}).strict().refine(
  ({ days }) => days.length < 2 || days[0] < days[1],
  { path: ["days"], message: "The second follow-up must be later than the first." },
);
export type CampaignPlanInput = z.infer<typeof campaignPlanInput>;

export const campaignPlanWrite = z.object({
  id: z.uuid(),
  revision: z.uuid().nullable(),
  plan: campaignPlanInput,
}).strict();
export type CampaignPlanWrite = z.infer<typeof campaignPlanWrite>;

export type CampaignPlan = CampaignPlanInput & { id: string; revision: string };
