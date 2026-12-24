import type { ApplicantPromptControl } from "./applicant-prompts";

export type ContactKey = "firstName" | "lastName" | "email" | "phone";
export type EducationKey = "bachelorUniversity" | "bachelorMajor" | "bachelorGraduationYear";
export type ReusableKey = "preferredName" | "city" | "githubUrl" | "portfolioUrl" | "linkedinUrl" | "earliestStartDate" | "residenceCountry" | "currentEmployer" | EducationKey;
export type ApplicationFieldKey = ContactKey | ReusableKey;

export type ApplicationControl = {
  kind: "text" | "long text" | "date" | "file upload" | "single choice" | "multiple choice" | "other";
  choiceCount?: number;
};

export type ApplicationQuestion = {
  id: string;
  label: string;
  required: boolean;
  suggest: ApplicationFieldKey | null;
  controls?: ApplicationControl[];
  requirementUnverified?: true;
  residenceOptions?: readonly string[];
  applicantPrompt?: ApplicantPromptControl;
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
  preferredName: { label: "Preferred name", type: "text", maxLength: 120 },
  city: { label: "City you live in", type: "text", maxLength: 100 },
  githubUrl: { label: "GitHub profile URL", type: "url", maxLength: 512 },
  portfolioUrl: { label: "Public portfolio URL", type: "url", maxLength: 512 },
  linkedinUrl: { label: "LinkedIn profile URL", type: "url", maxLength: 512 },
  residenceCountry: { label: "Current country of residence", type: "text", maxLength: 100 },
  currentEmployer: { label: "Current employer", type: "text", maxLength: 120 },
  bachelorUniversity: { label: "University for your completed bachelor’s degree", type: "text", maxLength: 160 },
  bachelorMajor: { label: "Major for your completed bachelor’s degree", type: "text", maxLength: 160 },
  bachelorGraduationYear: { label: "Completed bachelor’s graduation year (YYYY)", type: "text", maxLength: 4 },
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
  if (key === "residenceCountry" || key === "city") return /^[\p{L}\p{M}][\p{L}\p{M} .’'()-]*$/u.test(value);
  if (key === "bachelorGraduationYear") {
    return /^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= new Date().getUTCFullYear();
  }
  if (isEducationOrEmployerText(key)) {
    return /[\p{L}\p{N}]/u.test(value) && !isPlaceholder(value);
  }
  if (key === "earliestStartDate") {
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  if (key === "portfolioUrl" || key === "linkedinUrl" || key === "githubUrl") {
    if (!value.startsWith("https://") || /[\s\\?#]/u.test(value)) return false;
    try {
      const url = new URL(value);
      if (url.username || url.password || url.port || !url.hostname.includes(".")) return false;
      if (key === "githubUrl") return url.hostname === "github.com" && /^\/[a-z0-9-]+\/?$/i.test(url.pathname);
      return key !== "linkedinUrl" || (/^(?:www\.)?linkedin\.com$/.test(url.hostname)
        && /^\/in\/[a-z0-9%-]+\/?$/i.test(url.pathname));
    } catch {
      return false;
    }
  }
  if (key === "preferredName") return true;
  return isValidContact(key, value);
}

function isEducationOrEmployerText(key: ApplicationFieldKey): key is "currentEmployer" | "bachelorUniversity" | "bachelorMajor" {
  return key === "currentEmployer" || key === "bachelorUniversity" || key === "bachelorMajor";
}

function isPlaceholder(value: string): boolean {
  return /^(?:[-–—]+|n[./ ]?a\.?|none|unknown|unemployed|other(?:\b.*)?|not applicable|not currently employed|select(?:\b.*)?|please select(?:\b.*)?)$/iu.test(value.trim());
}

// Whole labels only. Keep regions, nationalities and partial matches distinct.
const countryNames = [
  ["turkey", "türkiye", "turkiye"],
  ["united states", "united states of america", "us", "u.s.", "usa", "u.s.a."],
  ["united kingdom", "uk", "u.k.", "united kingdom of great britain and northern ireland"],
  ["united arab emirates", "uae", "u.a.e."],
];

function countryKey(value: string) {
  const key = value.normalize("NFC").trim().replaceAll("İ", "i").toLowerCase();
  return countryNames.find((names) => names.includes(key))?.[0] ?? key;
}

export function buildReview(questions: readonly ApplicationQuestion[], contact: ApplicationDraft) {
  const answers = questions.map((question): Answer => {
    if (!question.suggest || question.requirementUnverified) {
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
    if (key === "residenceCountry") {
      const country = countryKey(value);
      const matches = question.residenceOptions?.filter((option) => countryKey(option) === country);
      if (matches?.length !== 1) {
        return { ...question, state: "manual", note: matches?.length
          ? "Multiple options match your approved country of residence. Choose one on Greenhouse."
          : "No option matches your approved country of residence. Check your profile or choose on Greenhouse." };
      }
      return { ...question, state: "ready", value: matches[0] };
    }
    return { ...question, state: "ready", value };
  });
  return {
    answers,
    ready: answers.filter((answer) => answer.state === "ready").length,
    requiredOutstanding: answers.filter((answer) => answer.required && answer.state !== "ready").length,
  };
}
