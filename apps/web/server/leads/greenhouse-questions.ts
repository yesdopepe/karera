// Read-only Greenhouse Job Board API; questions=true exposes public application
// metadata. No application input, personal data or API key is sent here.
// https://docs.greenhouse.io/job-board.html#retrieve-a-job
import type { ApplicationFieldKey } from "../../app/account/application-preview/greenhouse/answers";
export const releaseToolQuestionLabel = "Tell us about a release, deployment or CI/CD tool you built yourself, in Go or Ruby. What problem did it solve, what did you personally write, and what improved because of it?";
type ApplicationQuestion = { id: string; label: string; required: boolean; suggest: ApplicationFieldKey | null; draftKind?: "release_tool" };
export type GreenhouseApplicationResult =
  | { status: "ready"; title: string; url: string; questions: ApplicationQuestion[] }
  | { status: "not_found" | "unavailable" | "no_questions" };

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_QUESTIONS = 120;
const MAX_FIELDS = 20;
const REQUEST_TIMEOUT_MS = 5_000;
const BOARD = "gitlab";
const JOB_ID = /^[1-9][0-9]{0,17}$/;
const GREENHOUSE_HOSTS = new Set(["job-boards.greenhouse.io", "boards.greenhouse.io"]);
const entities: Record<string, string> = {
  amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"',
};

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function plainText(value: unknown, limit: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.slice(0, 8_000).replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/gi, (match, entity: string) => {
    const normalized = entity.toLowerCase();
    if (Object.hasOwn(entities, normalized)) return entities[normalized];
    if (!normalized.startsWith("#")) return match;
    const hex = normalized.startsWith("#x");
    const code = Number.parseInt(normalized.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code) : "";
  }).replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, " ")
    .trim();
  return text ? Array.from(text).slice(0, limit).join("") : null;
}

function safePostingUrl(value: unknown, id: string) {
  if (typeof value !== "string" || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    const path = `/${BOARD}/jobs/${id}`;
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !GREENHOUSE_HOSTS.has(url.hostname) || url.pathname.replace(/\/$/, "") !== path) return null;
    return `https://job-boards.greenhouse.io${path}`;
  } catch {
    return null;
  }
}

function suggestField(fields: readonly unknown[], label: string): ApplicationFieldKey | null {
  if (fields.length !== 1) return null;
  const field = object(fields[0]);
  // Check the control and exact label as well as its ID. The only custom
  // question allowed is an unambiguous LinkedIn profile request.
  if (!field) return null;
  const name = label.trim().toLowerCase();
  if (field.type === "input_text") {
    if (field.name === "website" && name === "portfolio url") return "portfolioUrl";
    if ((field.name === "linkedin" || /^question_\d+$/.test(String(field.name))) &&
        /^(?:linkedin profile|linkedin url|linkedin profile url)$/.test(name)) return "linkedinUrl";
  }
  if ((field.type === "input_text" || field.type === "input_date") &&
      field.name === "start_date" && name === "earliest start date") return "earliestStartDate";
  if (field.type !== "input_text") return null;
  switch (field.name) {
    case "first_name": return name === "first name" ? "firstName" : null;
    case "last_name": return name === "last name" ? "lastName" : null;
    case "email": return /^(?:e-mail|email)(?: address)?$/.test(name) ? "email" : null;
    case "phone": return /^(?:phone|telephone)(?: number)?$/.test(name) ? "phone" : null;
    default: return null;
  }
}

function readCoreQuestions(rows: unknown[]): ApplicationQuestion[] | null {
  if (rows.length > MAX_QUESTIONS) return null;
  const questions: ApplicationQuestion[] = [];
  for (const [index, value] of rows.entries()) {
    const question = object(value);
    if (!question || typeof question.required !== "boolean" || !Array.isArray(question.fields) ||
        !question.fields.length || question.fields.length > MAX_FIELDS) return null;
    if (question.fields.some((field) => {
      const f = object(field);
      return !f || typeof f.name !== "string" || typeof f.type !== "string";
    })) return null;
    if (question.fields.every((field) => object(field)?.type === "input_hidden")) continue;
    const label = plainText(question.label, 300);
    if (!label) return null;
    questions.push({
      id: `question-${index + 1}`, label, required: question.required,
      suggest: suggestField(question.fields, label),
      ...(label === releaseToolQuestionLabel && question.fields.length === 1 && object(question.fields[0])?.type === "textarea"
        ? { draftKind: "release_tool" as const } : {}),
    });
  }
  return questions;
}

function supplementalQuestions(body: Record<string, unknown>): ApplicationQuestion[] {
  const manual: ApplicationQuestion[] = [];
  const locations = Array.isArray(body.location_questions)
    ? body.location_questions.slice(0, MAX_QUESTIONS).map(object).filter((q) =>
      q && typeof q.required === "boolean" && Array.isArray(q.fields) && q.fields.some((field) => object(field)?.type === "input_text"),
    )
    : [];
  if (locations.length) manual.push({
    id: "manual-location", label: "Location (complete on the employer’s form)",
    required: locations.some((q) => q?.required === true), suggest: null,
  });

  const compliance = Array.isArray(body.data_compliance)
    ? body.data_compliance.slice(0, MAX_QUESTIONS).map(object) : [];
  // If explicit consent is requested, point to the employer. Do not display or
  // infer the actual consent answers, policy, or legal interpretation.
  if (compliance.some((q) => q && [q.requires_consent, q.requires_processing_consent, q.requires_retention_consent].includes(true))) {
    manual.push({ id: "manual-consent", label: "Privacy and consent (review on the employer’s form)",
      required: true, suggest: null });
  }

  const demographics = object(body.demographic_questions)?.questions;
  if (Array.isArray(demographics)) {
    const known = demographics.slice(0, MAX_QUESTIONS).map(object).filter((q) => q && typeof q.required === "boolean");
    if (known.length) manual.push({
      id: "manual-demographics", label: "Demographic section (review on the employer’s form)",
      required: known.some((q) => q?.required === true), suggest: null,
    });
  }
  return manual;
}

async function readBody(response: Response): Promise<unknown> {
  if (!response.body || !/application\/json\b/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error("Unexpected public job response");
  }
  if (Number(response.headers.get("content-length")) > MAX_BODY_BYTES) {
    await response.body.cancel();
    throw new Error("Public job response too large");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  let completed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) throw new Error("Public job response too large");
      text += decoder.decode(value, { stream: true });
    }
    completed = true;
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function makeGreenhouseQuestionReader(fetcher: typeof fetch) {
  return async (jobId: string): Promise<GreenhouseApplicationResult> => {
    if (typeof jobId !== "string" || !JOB_ID.test(jobId)) return { status: "not_found" };

    try {
      const response = await fetcher(`https://boards-api.greenhouse.io/v1/boards/${BOARD}/jobs/${jobId}?questions=true`, {
        method: "GET", headers: { Accept: "application/json" }, redirect: "error",
        cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status === 404 || response.status === 410) return { status: "not_found" };
      if (!response.ok) return { status: "unavailable" };
      const body = object(await readBody(response));
      if (!body) return { status: "unavailable" };
      const returnedId = typeof body.id === "string" ? body.id
        : typeof body.id === "number" && Number.isSafeInteger(body.id) ? String(body.id) : null;
      const url = safePostingUrl(body.absolute_url, jobId);
      const title = plainText(body.title, 200);
      if (returnedId !== jobId || !url || !title) return { status: "unavailable" };
      if (body.questions === undefined || body.questions === null) return { status: "no_questions" };
      if (!Array.isArray(body.questions)) return { status: "unavailable" };
      const questions = readCoreQuestions(body.questions);
      if (!questions) return { status: "unavailable" };
      if (!questions.length) return { status: "no_questions" };
      questions.push(...supplementalQuestions(body));
      return { status: "ready", title, url, questions };
    } catch {
      return { status: "unavailable" };
    }
  };
}

export async function getGreenhouseQuestions(jobId: string): Promise<GreenhouseApplicationResult> {
  return makeGreenhouseQuestionReader(fetch)(jobId);
}
