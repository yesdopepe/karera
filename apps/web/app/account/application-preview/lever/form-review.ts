import type { LeverFormQuestion } from "@/server/leads/lever-form";
import { isValidApplicationField, type ApplicationFieldKey } from "../greenhouse/answers";
import { isEligibleExpectedBachelorYear, type ApprovedApplicationContact } from "../profile/contact-schema";

type ApplicationDraft = ApprovedApplicationContact["contact"];

function valueOf(contact: ApplicationDraft | null, key: ApplicationFieldKey): string | null {
  const value = contact?.[key]?.trim();
  return value && isValidApplicationField(key, value) ? value : null;
}

function approvedValue(question: LeverFormQuestion, contact: ApplicationDraft | null, at: Date): string | null {
  if (question.requiredness === "unverified" || !question.mapping) return null;
  if (question.mapping === "bachelorGraduationYear" && contact?.expectedBachelorGraduationYear) {
    const year = contact.expectedBachelorGraduationYear;
    if (!question.acceptsExpectedBachelorYear || question.kind !== "single choice" ||
        question.requiredness !== "required" || !isEligibleExpectedBachelorYear(year, at) ||
        contact.bachelorGraduationYear || contact.bachelorUniversity || contact.bachelorMajor) return null;
    return question.choiceLabels?.filter((label) => label === year).length === 1 ? year : null;
  }
  if (question.kind === "single choice" && question.choiceLabels &&
      (question.mapping === "bachelorUniversity" || question.mapping === "bachelorMajor" ||
       question.mapping === "bachelorGraduationYear")) {
    const value = valueOf(contact, question.mapping);
    if (!value) return null;
    // No fuzzy matching or translation: preserve the uniquely matching employer label.
    const key = (text: string) => text.normalize("NFC").trim().toLocaleLowerCase("tr");
    const matches = question.choiceLabels.filter((label) => key(label) === key(value));
    return matches.length === 1 ? matches[0] : null;
  }
  if (question.kind !== "text") return null;
  if (question.mapping === "fullName") {
    const first = valueOf(contact, "firstName"), last = valueOf(contact, "lastName");
    return first && last ? `${first} ${last}` : null;
  }
  return valueOf(contact, question.mapping);
}

// Only prepares copyable text, never a browser action or a submission payload.
export function buildLeverFormReview(questions: readonly LeverFormQuestion[], contact: ApplicationDraft | null, at = new Date()) {
  const answers = questions.map((question) => {
    const value = approvedValue(question, contact, at);
    const expectedYear = question.mapping === "bachelorGraduationYear" && !!contact?.expectedBachelorGraduationYear;
    return { ...question, value, expectedYear };
  });
  const required = answers.filter((answer) => answer.requiredness === "required");
  const outstanding = required.filter((answer) => answer.value === null);
  return {
    answers,
    ready: answers.filter((answer) => answer.value !== null).length,
    knownRequired: required.length,
    requiredOutstanding: outstanding.length,
    nextRequired: outstanding[0] ? { id: outstanding[0].id, label: outstanding[0].label } : null,
    unverifiedCount: answers.filter((answer) => answer.requiredness === "unverified").length,
  };
}
