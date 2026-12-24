import type { UsagePolicy } from "../llm/usage";

type Limit = Omit<UsagePolicy, "purpose">;
const perMinute = (limit: number): Limit => ({ limit, windowSeconds: 60 });

/**
 * Procedures that call a model, a paid lookup or someone else's website, or
 * that check a password. Features also keep their own daily budgets; these
 * limits stop a runaway page or script much earlier.
 */
export const expensiveProcedures: Readonly<Record<string, Limit>> = {
  "account.delete": perMinute(10),
  "application.start": perMinute(10),
  "application.save": perMinute(20),
  "application.approve": perMinute(10),
  "campaign.approve": perMinute(10),
  "campaign.resume": perMinute(10),
  "jobs.addBoard": perMinute(6),
  "jobs.list": perMinute(120),
  "mail.disconnect": perMinute(6),
  "outreach.start": perMinute(6),
  "outreach.findContacts": perMinute(10),
  "outreach.verifyContact": perMinute(20),
  "outreach.createDraft": perMinute(10),
  "outreach.updateDraft": perMinute(20),
  "outreach.jobs": perMinute(120),
  "preferences.readText": perMinute(10),
};
/** Every other change. Far above what a person can do by hand. */
export const defaultMutationLimit = perMinute(120);

export function limitFor(path: string, type: string): Limit | null {
  return expensiveProcedures[path] ?? (type === "mutation" ? defaultMutationLimit : null);
}
