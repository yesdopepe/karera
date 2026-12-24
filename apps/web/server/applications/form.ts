import { hashPayload } from "../security/payload-hash";

export type FieldKind =
  | "text" | "textarea" | "email" | "phone" | "url"
  | "select" | "multiselect" | "radio" | "checkboxes"
  // A list the provider searches while you type: a city or a school.
  | "lookup"
  | "file" | "unknown";

/** Where on the form a field sits. Demographic and consent sections are never answered for the person. */
export type FieldSection = "main" | "education" | "demographic" | "consent";

export type FormField = {
  /** The provider's own id or name for the control. Stable between visits. */
  key: string;
  label: string;
  help?: string;
  kind: FieldKind;
  required: boolean;
  section: FieldSection;
  options?: string[];
  maxLength?: number;
};

export type AnswerValue = string | string[];

export type FormSnapshot = {
  adapter: string;
  company: string;
  title: string;
  location: string | null;
  url: string;
  fields: FormField[];
  /** Hash of the untouched form, and of the form once filled, when conditional questions show. */
  openHash: string;
  filledHash: string;
  captcha: boolean;
};

/** Covers what the person was asked: a new, removed, renamed or newly required question changes it. */
export function formHash(adapter: string, fields: readonly FormField[]): string {
  return hashPayload({
    adapter,
    fields: fields.map(({ key, label, help, kind, required, section, options }) =>
      ({ key, label, help: help ?? null, kind, required, section, options: options ?? null })),
  });
}

export const isEmpty = (value: AnswerValue | null | undefined): boolean =>
  value === null || value === undefined || (Array.isArray(value) ? value.length === 0 : value.trim() === "");

/** The place for the CV. Any other file has to be added by the person. */
export const resumeField = (fields: readonly FormField[]): FormField | undefined =>
  fields.find(({ kind, key }) => kind === "file" && /^(?:resume|cv)$/i.test(key));

const multiple = (kind: FieldKind) => kind === "multiselect" || kind === "checkboxes";

/** Null when the value can go into the field, otherwise what is wrong with it. */
export function checkAnswer(field: FormField, value: AnswerValue): string | null {
  if (field.kind === "file" || field.kind === "unknown") return "Karera cannot fill this field.";
  if (Array.isArray(value) !== multiple(field.kind)) return "Choose an answer from the list.";
  const values = Array.isArray(value) ? value : [value];
  if (new Set(values).size !== values.length) return "Choose each option once.";
  if (field.options && values.some((item) => item !== "" && !field.options!.includes(item))) return "Choose an answer from the list.";
  if (Array.isArray(value)) return null;
  if (field.maxLength && value.length > field.maxLength) return `Use ${field.maxLength} characters or fewer.`;
  if (field.kind !== "textarea" && /[\r\n]/.test(value)) return "Use a single line.";
  if (field.kind === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "Enter a valid email address.";
  if (field.kind === "phone" && value && value.replace(/\D/g, "").length < 6) return "Enter a valid phone number.";
  return null;
}
