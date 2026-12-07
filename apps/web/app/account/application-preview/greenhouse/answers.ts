export type ContactKey = "firstName" | "lastName" | "email" | "phone";
export type ReusableKey = "portfolioUrl" | "linkedinUrl" | "earliestStartDate";
export type ApplicationFieldKey = ContactKey | ReusableKey;

export type ApplicationQuestion = {
  id: string;
  label: string;
  required: boolean;
  suggest: ApplicationFieldKey | null;
};

export type ContactDraft = Record<ContactKey, string>;
export type ApplicationDraft = ContactDraft & Partial<Record<ReusableKey, string>>;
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

export const reusableFields = {
  portfolioUrl: { label: "Public portfolio URL", type: "url", maxLength: 512 },
  linkedinUrl: { label: "LinkedIn profile URL", type: "url", maxLength: 512 },
  earliestStartDate: { label: "Earliest start date", type: "date", maxLength: 10 },
} as const satisfies Record<ReusableKey, { label: string; type: string; maxLength: number }>;

export const applicationFields = { ...contactFields, ...reusableFields };

export const blankDraft: ContactDraft = { firstName: "", lastName: "", email: "", phone: "" };

export function isValidContact(key: ContactKey, value: string): boolean {
  if (value.length > contactFields[key].maxLength || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (key === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (key === "phone") return /^\+?[\d(). -]+$/.test(value) && value.replace(/\D/g, "").length >= 3;
  return true;
}

export function isValidApplicationField(key: ApplicationFieldKey, value: string): boolean {
  if (!value || value.length > applicationFields[key].maxLength || /[\p{Cc}\p{Cf}]/u.test(value)) return false;
  if (key === "earliestStartDate") {
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  if (key === "portfolioUrl" || key === "linkedinUrl") {
    if (!value.startsWith("https://") || /[\s\\?#]/u.test(value)) return false;
    try {
      const url = new URL(value);
      if (url.username || url.password || url.port || !url.hostname.includes(".")) return false;
      return key !== "linkedinUrl" || (/^(?:www\.)?linkedin\.com$/.test(url.hostname)
        && /^\/in\/[a-z0-9%-]+\/?$/i.test(url.pathname));
    } catch {
      return false;
    }
  }
  return isValidContact(key, value);
}

export function buildReview(questions: readonly ApplicationQuestion[], contact: ApplicationDraft) {
  const answers = questions.map((question): Answer => {
    if (!question.suggest) {
      return { ...question, state: "manual", note: "Complete this on the official application. Karera does not suggest an answer." };
    }
    const key = question.suggest;
    const value = (contact[key] ?? "").trim();
    if (!value) {
      if (Object.hasOwn(reusableFields, key)) {
        return { ...question, state: "manual",
          note: `No approved ${applicationFields[key].label.toLowerCase()}. Add it to your application profile to prepare this answer.` };
      }
      return {
        ...question, state: question.required ? "missing" : "optional",
        note: `Approve ${applicationFields[key].label.toLowerCase()} in your application profile to prepare this answer.`,
      };
    }
    if (!isValidApplicationField(key, value)) {
      return { ...question, state: "invalid", note: `Check ${applicationFields[key].label.toLowerCase()} in your application profile.` };
    }
    return { ...question, state: "ready", value };
  });
  return {
    answers,
    ready: answers.filter((answer) => answer.state === "ready").length,
    requiredOutstanding: answers.filter((answer) => answer.required && answer.state !== "ready").length,
  };
}
