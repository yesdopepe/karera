import { approvedCvFactsSchema, type ApprovedCvFacts } from "../profile/cv/facts";

export type EmployerAnswerQuestion = { label: string; draftKind?: "release_tool" };

export function draftEmployerProject(question: EmployerAnswerQuestion, approved: ApprovedCvFacts | null): string | null {
  if (question.draftKind !== "release_tool") return null;
  const facts = approvedCvFactsSchema.safeParse(approved);
  if (!facts.success) return null;
  const project = facts.data.facts.project;
  // Only the actual approved contribution is reused, verbatim. Do not join
  // skills or a role title to manufacture language, personal work, or outcomes.
  const activity = /^I (?:built|wrote|implemented|developed|created) (?:an? |the )?(?:(?:internal|automated|a new) )?(?:(?:ci\s*\/\s*cd|deployment|release|continuous (?:integration|delivery|deployment)) ){1,2}(?:tool|service|script|cli|program|pipeline)\b/i.test(project);
  const technology = /\b(?:in (?:Go|Ruby)|(?:Go|Ruby) (?:tool|service|script|cli|program|pipeline))\b/.test(project);
  const contribution = /^I (?:built|wrote|implemented|developed|created)\b/i.test(project);
  const ambiguous = /\b(?:never|not|didn['’]t|without|planning|plan to|would|might)\b/i.test(project)
    || /\b(?:we|someone|colleague|another person|team member)\b/i.test(project);
  return activity && technology && contribution && !ambiguous ? project : null;
}
