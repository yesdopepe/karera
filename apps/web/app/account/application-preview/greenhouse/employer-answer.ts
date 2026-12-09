import { releaseToolQuestionLabel } from "../../../../server/leads/greenhouse-questions";
import { approvedCvFactsSchema, type ApprovedCvFacts } from "../profile/cv/facts";

export type EmployerAnswerQuestion = { label: string; draftKind?: "release_tool" };

const requestedDetails = ["problem", "personal_work", "outcome"] as const;
export type RequestedProjectDetail = typeof requestedDetails[number];
type ProjectEvidence = { detail: RequestedProjectDetail; quote: string };
export type EmployerProjectReview =
  | { state: "manual"; reason: "unsupported" | "missing_approval" | "no_verified_match" }
  | {
      state: "draft";
      answer: string;
      source: { field: "project"; label: "Approved project contribution" };
      evidence: ProjectEvidence[];
      gaps: RequestedProjectDetail[];
    };

// Have one bounded clause carry ownership, domain, and implementation
// language together. Separate role or skills facts cannot supply any of them.
const releaseActivity = /^I (?:built|wrote|implemented|developed|created) (?:(?:an?|the) )?(?:(?:internal|automated|new) )?(?:(?<before>Go|Ruby) )?(?:(?:ci\s*\/\s*cd|deployment|release|continuous (?:integration|delivery|deployment)) ){1,2}(?:(?<between>Go|Ruby) )?(?:tool|service|script|cli|program|pipeline)\b(?: in (?<after>Go|Ruby)\b)?/iu;
const ambiguous = /\b(?:never|not|didn['’]t|without|planning|plan to|would|might|could|maybe|we|someone|colleague|another person|team member)\b/iu;
const implementationBoundary = /^(?:$|[.!?,;:]| (?:to|for|because|when|after|that|which|and)\b)/iu;
const conflictingLanguage = /\b(?:in|using) (?:Python|Java(?:Script)?|TypeScript|Rust|Bash|Shell|Kotlin|C#|C\+\+)(?![\p{L}\p{N}])/iu;
const problemOrPurpose = /(?:\b(?:to (?:address|solve|fix|reduce|prevent|avoid|improve|speed up|make)|because|the problem was)\s+[^.!?;]+)[^\S\r\n]*/iu;
const observedOutcome = /(?:^|[.!?;]\s+|,\s+)(?:as a result,? |afterward,? )?(?:it|(?:this|the) (?:tool|service|script|cli|program|pipeline)) (?:reduced|cut|lowered|improved|shortened|sped up|increased|eliminated|saved) [^.!?;]+/iu;

export function reviewEmployerProject(
  question: EmployerAnswerQuestion,
  approved: ApprovedCvFacts | null,
): EmployerProjectReview {
  if (question.draftKind !== "release_tool" || question.label !== releaseToolQuestionLabel) {
    return { state: "manual", reason: "unsupported" };
  }
  const parsed = approvedCvFactsSchema.safeParse(approved);
  if (!parsed.success || !parsed.data.facts.project) return { state: "manual", reason: "missing_approval" };
  const project = parsed.data.facts.project;
  const activity = releaseActivity.exec(project);
  const language = activity?.groups && (activity.groups.before || activity.groups.between || activity.groups.after);
  if (!activity || (language !== "Go" && language !== "Ruby") || ambiguous.test(project)
      || !implementationBoundary.test(project.slice(activity[0].length)) || conflictingLanguage.test(project)) {
    return { state: "manual", reason: "no_verified_match" };
  }

  // Evidence is an extract from the one owner-approved fact. A stated goal
  // cannot satisfy the outcome slot. The answer itself stays wholly verbatim.
  const evidence: ProjectEvidence[] = [{ detail: "personal_work", quote: activity[0] }];
  const problem = problemOrPurpose.exec(project)?.[0].trim();
  const outcome = observedOutcome.exec(project)?.[0].replace(/^[.!?;,]\s*/, "").trim();
  if (problem) evidence.push({ detail: "problem", quote: problem });
  if (outcome) evidence.push({ detail: "outcome", quote: outcome });
  return {
    state: "draft",
    answer: project,
    source: { field: "project", label: "Approved project contribution" },
    evidence,
    gaps: requestedDetails.filter((detail) => !evidence.some((entry) => entry.detail === detail)),
  };
}

// Retain the string-only contract for existing callers.
export function draftEmployerProject(question: EmployerAnswerQuestion, approved: ApprovedCvFacts | null): string | null {
  const review = reviewEmployerProject(question, approved);
  return review.state === "draft" ? review.answer : null;
}
