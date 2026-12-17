import { currentEmploymentTitle } from "../../../onboarding/cv-intake";
import { z } from "zod";

export const cvTextLimit = 16_000;
export const cvFactFields = {
  role: { label: "Role or title", limit: 80 },
  skills: { label: "Skills", limit: 160 },
  project: { label: "Project contribution", limit: 220 },
} as const;

export type CvFactKey = keyof typeof cvFactFields;
export type CvFactDraft = Record<CvFactKey, string>;
export const blankCvFacts: CvFactDraft = { role: "", skills: "", project: "" };
export const cvFactKeys = Object.keys(cvFactFields) as CvFactKey[];

function safeFactText(value: string) {
  // These fields are work facts, not a place for contact info, links or identity numbers.
  return !/[\r\n\p{Cc}\p{Cf}]/u.test(value)
    && !/@|https?:\/\/|www\./i.test(value)
    && !/\d[\d ().+-]{6,}\d/.test(value);
}

const factString = (key: CvFactKey) => z.string().trim().max(cvFactFields[key].limit)
  .refine(safeFactText, "Enter one short work fact without links, contact details, or identity numbers.");

export const cvFactDraftSchema = z.object({
  role: factString("role"),
  skills: factString("skills"),
  project: factString("project"),
}).strict();

export const approvedCvFactsSchema = z.object({
  v: z.literal(1),
  approvedAt: z.iso.datetime(),
  facts: cvFactDraftSchema.refine((facts) => cvFactKeys.some((key) => Boolean(facts[key]))),
}).strict();

export type ApprovedCvFacts = z.infer<typeof approvedCvFactsSchema>;

const labels: Record<string, CvFactKey> = {
  role: "role", title: "role", "job title": "role", unvan: "role", gorev: "role",
  skills: "skills", "technical skills": "skills", beceriler: "skills", yetkinlikler: "skills",
  project: "project", "project contribution": "project", proje: "project", "proje katkısı": "project",
};

function labelKey(label: string): CvFactKey | undefined {
  const normalized = label.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return Object.hasOwn(labels, normalized) ? labels[normalized] : undefined;
}

// Keep whole, recognized skills only. Prioritize breadth across categories
// when the source section is longer than the review field.
const skillNames = new Set([
  "python", "javascript", "typescript", "c", "c++", "java", "go", "rust", "sql", "react", "react.js",
  "next.js", "node.js", "fastapi", "django", "flask", "pandas", "numpy", "matplotlib", "scikit-learn",
  "transformers", "pytorch", "tensorflow", "langchain", "rag", "postgresql", "mongodb", "mysql",
  "redis", "docker", "kubernetes", "aws", "azure", "git", "linux", "jupyter notebook", "mcp",
]);

function groupedSkills(text: string) {
  const groups: string[][] = [];
  let active = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:technical )?skills\s*:?\s*$/i.test(line)) { active = true; continue; }
    if (!active || !line.trim()) continue;
    const match = /^\s*(?:programming(?: & web)?|programming languages|ai, data science & ml|databases(?: & infrastructure)?|tools(?: & frameworks)?|frameworks|cloud|libraries)\s*:\s*(.+)$/i.exec(line);
    if (!match) { active = false; continue; }
    groups.push(match[1].split(/[,;]/).map(v => v.trim()).filter(v => skillNames.has(v.toLowerCase())));
  }
  const result = new Map<string, string>();
  for (let i = 0; i < Math.max(0, ...groups.map(group => group.length)); i++) {
    for (const group of groups) {
      const skill = group[i];
      if (!skill || result.has(skill.toLowerCase())) continue;
      if ([...result.values(), skill].join(", ").length <= cvFactFields.skills.limit) result.set(skill.toLowerCase(), skill);
    }
  }
  return [...result.values()].join(", ");
}

export function extractCvFactDraft(text: string): { facts: CvFactDraft; ambiguous: CvFactKey[] } {
  const facts = { ...blankCvFacts };
  const accepted = { role: new Set<string>(), skills: new Set<string>(), project: new Set<string>() };
  for (const line of text.slice(0, cvTextLimit).split(/\r?\n/)) {
    const match = /^\s*(?:[-•]\s*)?([^:\r\n]{1,35})\s*:\s*(.+)$/.exec(line);
    if (!match) continue;
    const key = labelKey(match[1]);
    if (!key) continue;
    const result = factString(key).safeParse(match[2]);
    if (result.success && result.data) accepted[key].add(result.data);
  }
  if (text.length <= cvTextLimit) {
    const role = currentEmploymentTitle(text);
    if (!accepted.role.size && role) accepted.role.add(role);
    const skills = groupedSkills(text);
    if (!accepted.skills.size && skills && factString("skills").safeParse(skills).success) accepted.skills.add(skills);
  }
  const ambiguous: CvFactKey[] = [];
  for (const key of cvFactKeys) {
    if (accepted[key].size === 1) facts[key] = Array.from(accepted[key])[0];
    else if (accepted[key].size > 1) ambiguous.push(key);
  }
  return { facts, ambiguous };
}

export type ExperienceDryRun = { answer: string; sources: Array<{ label: string; value: string }> };

export function experienceDryRun(approved: ApprovedCvFacts | null): ExperienceDryRun | null {
  const parsed = approvedCvFactsSchema.safeParse(approved);
  if (!parsed.success) return null;
  const { facts } = parsed.data;
  const text = (prefix: string, value: string) => value ? `${prefix}${value}${/[.!?]$/.test(value) ? "" : "."}` : "";
  const answer = [
    text("My background includes the role of ", facts.role),
    text("My skills include ", facts.skills),
    text("One project contribution: ", facts.project),
  ].filter(Boolean).join(" ");
  return { answer, sources: cvFactKeys.flatMap((key) => facts[key] ? [{ label: cvFactFields[key].label, value: facts[key] }] : []) };
}

