// Read-only Greenhouse Job Board API; questions=true exposes public application
// metadata. No application input, personal data or API key is sent here.
// https://docs.greenhouse.io/job-board.html#retrieve-a-job
import type { ApplicationControl, ApplicationFieldKey, ApplicationQuestion as ReviewQuestion } from "../../app/account/application-preview/greenhouse/answers";
import type { ApplicantPromptControl } from "../../app/account/application-preview/greenhouse/applicant-prompts";
export const languagePromptLabel = "What is your primary programming language and/or framework?";
export const sponsorshipPromptLabel = "Will you now or in the future require sponsorship for a visa to remain in your current location?";
export const priorEmploymentPromptLabel = "Have you previously worked at or consulted for GitLab?";
// Frozen Q3 inventory: Greenhouse job 8556658002, group q12. The
// inventory records two choices, but not their labels or values: check them live.
const scriptingSelfAssessment = {
  jobId: "8556658002",
  fieldName: "question_36667494002",
  label: "Do you have strong proficiency in at least one modern scripting language (Python, JavaScript/TypeScript, or similar) and a solid understanding of REST APIs, GraphQL, and integration patterns?",
} as const;
export const releaseToolQuestionLabel = "Tell us about a release, deployment or CI/CD tool you built yourself, in Go or Ruby. What problem did it solve, what did you personally write, and what improved because of it?";
export const aiReviewToolQuestionLabel = "Please describe your experience building AI-assisted / Agentic code review and testing tools / workflows, either on a personal level or production-ready scale.";
type ApplicationQuestion = ReviewQuestion & { draftKind?: "release_tool" | "ai_review_tool" };

// Only known, standalone custom questions can receive a project draft. Match
// the original label, not a truncated or stripped display approximation.
function projectDraftKind(rawLabel: unknown, field: Record<string, unknown>): ApplicationQuestion["draftKind"] {
  if (field.type !== "textarea" || !/^question_[0-9]+$/.test(String(field.name))) return undefined;
  // Greenhouse may pad a label with ordinary spaces. Do not decode markup,
  // collapse internal whitespace or strip invisible Unicode before matching.
  if (typeof rawLabel !== "string" || rawLabel.length > 300) return undefined;
  const label = rawLabel.replace(/^ +| +$/gu, "");
  if (label === releaseToolQuestionLabel) return "release_tool";
  if (label === aiReviewToolQuestionLabel) return "ai_review_tool";
  return undefined;
}

export type GreenhouseApplicationResult =
  | { status: "ready"; title: string; url: string; questions: ApplicationQuestion[]; coreMetadataUnavailable?: true }
  | { status: "not_found" | "unavailable" | "no_questions" };

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_QUESTIONS = 120;
const MAX_FIELDS = 20;
const MAX_CHOICES = 300;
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

const controlKinds = new Map<string, ApplicationControl["kind"]>([
  ["input_text", "text"], ["textarea", "long text"], ["input_date", "date"],
  ["input_file", "file upload"], ["multi_value_single_select", "single choice"],
  ["multi_value_multi_select", "multiple choice"],
]);

function describeControl(field: Record<string, unknown>): ApplicationControl {
  const kind = controlKinds.get(String(field.type)) ?? "other";
  return (kind === "single choice" || kind === "multiple choice") && Array.isArray(field.values)
    ? { kind, choiceCount: field.values.length }
    : { kind };
}

function publishedResidenceOptions(field: Record<string, unknown>, label: string): string[] | undefined {
  if (field.type !== "multi_value_single_select" || !/^question_\d+$/.test(String(field.name)) ||
      !/^what is your current country of residence\?$/i.test(label) ||
      !Array.isArray(field.values) || !field.values.length || field.values.length > MAX_CHOICES) return undefined;
  const choices = field.values.map((entry) => {
    const option = object(entry);
    // For exact matching, don't normalize arbitrary HTML or truncated labels.
    return typeof option?.label === "string" && option.label.length <= 100 &&
      !/[<>\p{Cc}\p{Cf}]/u.test(option.label) && option.label.trim() ? option.label.trim() : null;
  });
  return choices.every((choice): choice is string => choice !== null) ? choices : undefined;
}

// Only offer questions whose complete original shape is understood. In
// particular, display-label normalization must not erase scope restrictions.
function readApplicantPrompt(question: Record<string, unknown>, field: Record<string, unknown>, jobId: string): ApplicantPromptControl | undefined {
  if (question.required !== true || Object.keys(question).some(key => !["required", "fields", "label"].includes(key)) ||
      typeof field.name !== "string" || !/^question_[0-9]{1,18}$/u.test(field.name)) return undefined;
  if (question.label === languagePromptLabel && field.type === "input_text" &&
      Object.keys(field).every(key => key === "name" || key === "type")) {
    return { kind: "short-text", sourceKey: field.name };
  }
  // Present the prompt for an explicit, review-local answer only. A saved
  // language or project fact cannot establish this compound self-assessment.
  const isPinnedScriptingQuestion = jobId === scriptingSelfAssessment.jobId &&
    field.name === scriptingSelfAssessment.fieldName && question.label === scriptingSelfAssessment.label;
  if ((!isPinnedScriptingQuestion && question.label !== sponsorshipPromptLabel && question.label !== priorEmploymentPromptLabel) ||
      field.type !== "multi_value_single_select" ||
      Object.keys(field).some(key => !["name", "type", "values"].includes(key)) ||
      !Array.isArray(field.values) || field.values.length !== 2) return undefined;
  const choices = field.values.map(value => {
    const option = object(value);
    if (!option || Object.keys(option).some(key => key !== "label" && key !== "value") ||
        (option.label !== "Yes" && option.label !== "No")) return null;
    const id = option.value;
    if (typeof id === "number" ? !Number.isSafeInteger(id) || id <= 0 :
        typeof id !== "string" || !/^[1-9][0-9]{0,17}$/u.test(id)) return null;
    return { label: option.label, id: String(id) };
  });
  const [first, second] = choices;
  if (!first || !second || first.label === second.label || first.id === second.id) return undefined;
  return { kind: "yes-no", sourceKey: field.name + ":" + JSON.stringify(choices) };
}

function readCoreQuestions(rows: unknown[], jobId: string): ApplicationQuestion[] | null {
  if (rows.length > MAX_QUESTIONS) return null;
  const questions: ApplicationQuestion[] = [];
  const fieldCounts = new Map<string, number>();
  for (const value of rows) {
    const fields = object(value)?.fields;
    if (!Array.isArray(fields) || fields.length > MAX_FIELDS) return null;
    for (const candidate of fields) {
      const name = object(candidate)?.name;
      if (typeof name === "string") fieldCounts.set(name, (fieldCounts.get(name) ?? 0) + 1);
    }
  }
  for (const [index, value] of rows.entries()) {
    const question = object(value);
    if (!question || (question.required != null && typeof question.required !== "boolean") ||
        !Array.isArray(question.fields) ||
        !question.fields.length || question.fields.length > MAX_FIELDS) return null;
    if (question.fields.some((field) => {
      const f = object(field);
      return !f || typeof f.name !== "string" || typeof f.type !== "string";
    })) return null;
    const visible = (question.fields as Record<string, unknown>[]).filter((field) => field.type !== "input_hidden");
    if (!visible.length) continue;
    const label = plainText(question.label, 300);
    if (!label) return null;
    const known = typeof question.required === "boolean";
    const residenceOptions = known && question.fields.length === 1 ? publishedResidenceOptions(visible[0], label) : undefined;
    const draftKind = known && question.fields.length === 1 ? projectDraftKind(question.label, visible[0]) : undefined;
    const applicantPrompt = question.fields.length === 1 && fieldCounts.get(String(visible[0].name)) === 1
      ? readApplicantPrompt(question, visible[0], jobId) : undefined;
    questions.push({
      id: `question-${index + 1}`, label, required: question.required === true,
      ...(!known ? { requirementUnverified: true } : {}),
      suggest: !known ? null : residenceOptions ? "residenceCountry" : suggestField(question.fields, label),
      controls: visible.map(describeControl),
      ...(residenceOptions ? { residenceOptions } : {}),
      ...(draftKind ? { draftKind } : {}),
      ...(applicantPrompt ? { applicantPrompt } : {}),
    });
  }
  return questions;
}

function supplementalQuestions(body: Record<string, unknown>): ApplicationQuestion[] {
  const manual: ApplicationQuestion[] = [];
  const locations = body.location_questions;
  if (Array.isArray(locations)) {
    for (const [index, value] of locations.slice(0, MAX_QUESTIONS).entries()) {
      const q = object(value);
      const visible = Array.isArray(q?.fields) ? q.fields.slice(0, MAX_FIELDS).map(object)
        .filter((f): f is Record<string, unknown> => f !== null && typeof f.type === "string" && f.type !== "input_hidden") : [];
      // Coordinates and other provider-managed hidden controls are not user answers.
      if (Array.isArray(q?.fields) && q.fields.length && q.fields.every((f) => object(f)?.type === "input_hidden")) continue;
      const known = typeof q?.required === "boolean" && visible.length > 0 && Array.isArray(q.fields) &&
        q.fields.length <= MAX_FIELDS && q.fields.every((field) => typeof object(field)?.type === "string");
      manual.push({
        id: index === 0 ? "manual-location" : `manual-location-${index + 1}`,
        label: plainText(q?.label, 300) ?? "Location (complete on the employer’s form)",
        required: known && q?.required === true, suggest: null, controls: visible.map(describeControl),
        ...(!known ? { requirementUnverified: true } : {}),
      });
    }
    if (locations.length > MAX_QUESTIONS) manual.push({
      id: "manual-location-more", label: "Additional location requirements", required: false, suggest: null, requirementUnverified: true,
    });
  } else if (locations != null) manual.push({
    id: "manual-location", label: "Location (complete on the employer’s form)", required: false, suggest: null, requirementUnverified: true,
  });

  // Greenhouse can wrap EEOC questions in a section with its own type.
  // Only the nested question carries requiredness. Never expose sensitive labels,
  // choices, or prompt these groups through the suggestion engine.
  if (Array.isArray(body.compliance)) {
    let count = 0;
    let capped = body.compliance.length > MAX_QUESTIONS;
    for (const entry of body.compliance.slice(0, MAX_QUESTIONS)) {
      const section = object(entry);
      const rows = Array.isArray(section?.questions) ? section.questions : [entry];
      for (const value of rows) {
        if (count === MAX_QUESTIONS) { capped = true; break; }
        count++;
        const q = object(value);
        if (Array.isArray(q?.fields) && q.fields.length && q.fields.every((f) => object(f)?.type === "input_hidden")) continue;
        const known = typeof q?.required === "boolean";
        manual.push({
          id: `manual-compliance-${count}`, label: `Compliance question ${count} (review on the employer’s form)`,
          required: q?.required === true, suggest: null,
          ...(!known ? { requirementUnverified: true } : {}),
        });
      }
      if (count === MAX_QUESTIONS && capped) break;
    }
    if (capped) manual.push({
      id: "manual-compliance-more", label: "Additional compliance questions", required: false, suggest: null, requirementUnverified: true,
    });
  } else if (body.compliance != null) manual.push({
    id: "manual-compliance", label: "Compliance requirements", required: false, suggest: null, requirementUnverified: true,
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
  if (body.demographic_questions != null && !Array.isArray(demographics)) manual.push({
    id: "manual-demographics", label: "Demographic requirements", required: false, suggest: null, requirementUnverified: true,
  });
  if (Array.isArray(demographics)) {
    for (const [index, value] of demographics.slice(0, MAX_QUESTIONS).entries()) {
      const q = object(value);
      manual.push({
        id: index === 0 ? "manual-demographics" : `manual-demographics-${index + 1}`,
        label: `Demographic question ${index + 1} (review on the employer’s form)`,
        required: q?.required === true, suggest: null,
        ...(typeof q?.required !== "boolean" ? { requirementUnverified: true } : {}),
      });
    }
    if (demographics.length > MAX_QUESTIONS) manual.push({
      id: "manual-demographics-more", label: "Additional demographic questions", required: false, suggest: null, requirementUnverified: true,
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
      const coreMissing = body.questions == null;
      if (!coreMissing && !Array.isArray(body.questions)) return { status: "unavailable" };
      const questions = readCoreQuestions(Array.isArray(body.questions) ? body.questions : [], jobId);
      if (!questions) return { status: "unavailable" };
      questions.push(...supplementalQuestions(body));
      if (!questions.length) return { status: "no_questions" };
      // Supplemental groups can be published independently. Keep them visible
      // without claiming a complete inventory when the core array was omitted.
      return { status: "ready", title, url, questions, ...(coreMissing ? { coreMetadataUnavailable: true } : {}) };
    } catch {
      return { status: "unavailable" };
    }
  };
}

export async function getGreenhouseQuestions(jobId: string): Promise<GreenhouseApplicationResult> {
  return makeGreenhouseQuestionReader(fetch)(jobId);
}
