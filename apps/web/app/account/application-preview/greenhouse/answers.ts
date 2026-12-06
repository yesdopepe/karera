export type ContactKey = "firstName" | "lastName" | "email" | "phone";

export type ApplicationQuestion = {
  id: string;
  label: string;
  required: boolean;
  suggest: ContactKey | null;
};

export type ContactDraft = Record<ContactKey, string>;
type AnswerState = "ready" | "missing" | "invalid" | "manual" | "optional";

export type Answer = ApplicationQuestion & (
  | { state: "ready"; value: string }
  | { state: Exclude<AnswerState, "ready">; note: string }
);

export const contactFields = {
  firstName: { label: "First name", type: "text", maxLength: 120 },
  lastName: { label: "Last name", type: "text", maxLength: 120 },
  email: { label: "Email", type: "email", maxLength: 254 },
  phone: { label: "Phone", type: "tel", maxLength: 40 },
} as const satisfies Record<ContactKey, { label: string; type: string; maxLength: number }>;

export const blankDraft: ContactDraft = { firstName: "", lastName: "", email: "", phone: "" };

export function isValidContact(key: ContactKey, value: string): boolean {
  if (value.length > contactFields[key].maxLength || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (key === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (key === "phone") return /^\+?[\d(). -]+$/.test(value) && value.replace(/\D/g, "").length >= 3;
  return true;
}

export function buildReview(questions: readonly ApplicationQuestion[], contact: ContactDraft) {
  const answers = questions.map((question): Answer => {
    if (!question.suggest) {
      return { ...question, state: "manual", note: "Complete this on the official application. Karera does not suggest an answer." };
    }
    const key = question.suggest;
    const value = contact[key].trim();
    if (!value) {
      return {
        ...question, state: question.required ? "missing" : "optional",
        note: `Approve ${contactFields[key].label.toLowerCase()} in your application profile to prepare this answer.`,
      };
    }
    if (!isValidContact(key, value)) {
      return { ...question, state: "invalid", note: `Check ${contactFields[key].label.toLowerCase()} in your application profile.` };
    }
    return { ...question, state: "ready", value };
  });
  return {
    answers,
    ready: answers.filter((answer) => answer.state === "ready").length,
    requiredOutstanding: answers.filter((answer) => answer.required && answer.state !== "ready").length,
  };
}
