import type { LeverFormQuestion } from "@/server/leads/lever-form";
import { isValidApplicationField, type ApplicationDraft, type ApplicationFieldKey } from "../greenhouse/answers";

function valueOf(contact: ApplicationDraft | null, key: ApplicationFieldKey): string | null {
  const value = contact?.[key]?.trim();
  return value && isValidApplicationField(key, value) ? value : null;
}

function approvedValue(question: LeverFormQuestion, contact: ApplicationDraft | null): string | null {
  if (question.requiredness === "unverified" || !question.mapping) return null;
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
export function buildLeverFormReview(questions: readonly LeverFormQuestion[], contact: ApplicationDraft | null) {
  const answers = questions.map((question) => ({ ...question, value: approvedValue(question, contact) }));
  return {
    answers,
    ready: answers.filter((answer) => answer.value !== null).length,
    requiredOutstanding: answers.filter((answer) => answer.requiredness === "required" && answer.value === null).length,
    unverifiedCount: answers.filter((answer) => answer.requiredness === "unverified").length,
  };
}
