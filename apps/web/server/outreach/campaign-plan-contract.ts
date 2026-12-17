import { z } from "zod";

const scalar = (max: number) => z.string().trim().min(1).max(max).refine(
  (value) => !/[\x00-\x1f\x7f]/u.test(value) && !/[^\s@]+@[^\s@]+/u.test(value),
  "Use one line without an email address.",
);
const planShape = {
  name: scalar(80),
  audience: scalar(160),
  days: z.array(z.number().int().min(2).max(30)).max(2),
};
const increasingDays = ({ days }: { days: number[] }) => days.length < 2 || days[0] < days[1];
export const campaignPlanInput = z.object(planShape).strict().refine(
  increasingDays,
  { path: ["days"], message: "The second follow-up must be later than the first." },
);
export type CampaignPlanInput = z.infer<typeof campaignPlanInput>;

export const campaignPlanId = z.uuid();
export const campaignPlanWrite = z.object({
  id: campaignPlanId,
  revision: z.uuid().nullable(),
  plan: campaignPlanInput,
}).strict();
export type CampaignPlanWrite = z.infer<typeof campaignPlanWrite>;

export const campaignPlanRead = z.object({ id: campaignPlanId, revision: z.uuid(), ...planShape }).strict().refine(increasingDays);
export type CampaignPlan = z.infer<typeof campaignPlanRead>;

export const campaignPlanSummaryList = z.object({
  drafts: z.array(z.object({ id: campaignPlanId, name: planShape.name }).strict()).max(8),
}).strict();
export type CampaignPlanSummary = z.infer<typeof campaignPlanSummaryList>["drafts"][number];
