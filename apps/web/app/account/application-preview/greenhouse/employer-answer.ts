import { aiReviewToolQuestionLabel, releaseToolQuestionLabel } from "../../../../server/leads/greenhouse-questions";
import type { ApplicationQuestion } from "./answers";
import { approvedCvFactsSchema, type ApprovedCvFacts } from "../profile/cv/facts";

export type EmployerAnswerQuestion = Pick<ApplicationQuestion, "label" | "controls" | "requirementUnverified"> & {
  draftKind?: "release_tool" | "ai_review_tool";
};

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
// This employer asks about building both code review and testing tools. An
// AI skill, a code-review habit or a test project alone isn't that claim.
const aiReviewActivity = /^I (?:built|wrote|implemented|developed|created) (?:(?:an?|the) )?(?:(?:internal|personal|automated) )?(?:AI[- ]assisted|agentic|AI[- ]powered) code[- ]review and testing (?:tool|workflow)s?\b(?: in (?:Go|Ruby|Python|Java(?:Script)?|TypeScript|Rust)\b)?/iu;
const ambiguous = /\b(?:never|not|didn['’]t|without|planning|plan to|would|might|could|maybe|we|someone|colleague|another person|team|others|instead|except|actually|hypothetical|fictional)\b/iu;
const personalData = /\b(?:visa|sponsorship|work authorization|salary|citizenship|nationality|passport|disability|religion|ethnicity|gender|medical|pregnan(?:t|cy))\b/iu;
const implementationBoundary = /^(?:$|[.!?,;:]| (?:to|for|because|when|after|that|which|and)\b)/iu;
const conflictingLanguage = /\b(?:in|using) (?:Python|Java(?:Script)?|TypeScript|Rust|Bash|Shell|Kotlin|C#|C\+\+)(?![\p{L}\p{N}])/iu;
// Preserve decimal metrics in verbatim evidence (e.g. "2.5 minutes").
const problemOrPurpose = /\b(?:to (?:address|solve|fix|reduce|prevent|avoid|improve|speed up|make)|because|the problem was)\s+(?:[^.!?;]|\.(?=\d))+/iu;
const observedOutcome = /(?:^|[.!?;]\s+|,\s+)(?:as a result,? |afterward,? )?(?:it|(?:this|the) (?:tool|service|script|cli|program|pipeline|workflow)) (?:reduced|cut|lowered|improved|shortened|sped up|increased|eliminated|saved) (?:[^.!?;]|\.(?=\d))+/iu;

export function reviewEmployerProject(
  question: EmployerAnswerQuestion,
  approved: ApprovedCvFacts | null,
): EmployerProjectReview {
  const isRelease = question.draftKind === "release_tool" && question.label === releaseToolQuestionLabel;
  const isAiReview = question.draftKind === "ai_review_tool" && question.label === aiReviewToolQuestionLabel;
  if ((!isRelease && !isAiReview) || question.requirementUnverified ||
      (question.controls && (question.controls.length !== 1 || question.controls[0].kind !== "long text"))) {
    return { state: "manual", reason: "unsupported" };
  }
  const parsed = approvedCvFactsSchema.safeParse(approved);
  if (!parsed.success || !parsed.data.facts.project) return { state: "manual", reason: "missing_approval" };
  const project = parsed.data.facts.project;
  const activity = (isRelease ? releaseActivity : aiReviewActivity).exec(project);
  const language = activity?.groups && (activity.groups.before || activity.groups.between || activity.groups.after);
  if (!activity || ambiguous.test(project) || personalData.test(project) || !implementationBoundary.test(project.slice(activity[0].length))
      || (isRelease && ((language !== "Go" && language !== "Ruby") || conflictingLanguage.test(project)))) {
    return { state: "manual", reason: "no_verified_match" };
  }

  // Evidence is an extract from the one owner-approved fact. A stated goal
  // cannot satisfy the outcome slot. The answer itself stays wholly verbatim.
  const evidence: ProjectEvidence[] = [{ detail: "personal_work", quote: activity[0] }];
  const problem = problemOrPurpose.exec(project)?.[0].trim();
  const outcome = observedOutcome.exec(project)?.[0].replace(/^[.!?;,]\s*/, "").trim();
  // Don't copy a second, unrelated sentence onto the employer's draft. Only
  // the contribution, an optional purpose, and an observed result belong here.
  const clauses = project.split(/[.!?;]+\s+/u).slice(1);
  if (clauses.some((clause) => {
    const text = clause.replace(/[.!?;]+$/, "");
    return text !== problem && text !== outcome;
  })) return { state: "manual", reason: "no_verified_match" };
  if (problem) evidence.push({ detail: "problem", quote: problem });
  if (outcome) evidence.push({ detail: "outcome", quote: outcome });
  return {
    state: "draft",
    answer: project,
    source: { field: "project", label: "Approved project contribution" },
    evidence,
    // The AI tooling question does not require metrics or a problem statement.
    gaps: isRelease ? requestedDetails.filter((detail) => !evidence.some((entry) => entry.detail === detail)) : [],
  };
}

// The chat and task checkpoint may retain this count, never the project or
// answer. A draft (even with all evidence present) still requires review.
export function summarizeEmployerDrafts(questions: readonly EmployerAnswerQuestion[], approved: ApprovedCvFacts | null) {
  const draftCount = questions.filter((question) => reviewEmployerProject(question, approved).state === "draft").length;
  return { draftCount };
}

// Retain the string-only contract for existing callers.
export function draftEmployerProject(question: EmployerAnswerQuestion, approved: ApprovedCvFacts | null): string | null {
  const review = reviewEmployerProject(question, approved);
  return review.state === "draft" ? review.answer : null;
}
