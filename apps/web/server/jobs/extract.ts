import { z } from "zod";

import type { Llm } from "../llm/client";
import { dimensions, valuesOf, type JobFeatureValues } from "./vocabulary";

/** Raise this when the prompt, the fields or the checks change. Old readings are then replaced. */
export const extractionVersion = "karera-extract-v1";
export const maxPostingText = 20_000;

const field = <T extends z.ZodType>(value: T) => z.object({
  // The quote comes first so the model finds the text before it decides.
  quote: z.string().max(400).nullable(),
  value: value.nullable(),
}).strict();

export const extractionSchema = z.object({
  work_mode: field(z.enum(valuesOf("work_mode"))),
  task_family: field(z.enum(valuesOf("task_family"))),
  seniority: field(z.enum(valuesOf("seniority"))),
  location_market: field(z.enum(valuesOf("location_market"))),
  company_type: field(z.enum(valuesOf("company_type"))),
  language: field(z.string().max(12)),
}).strict();

export type ExtractedFeatures = { values: JobFeatureValues & { language: string | null }; evidence: Record<string, string> };

const instructions = `You read one job posting and report six facts about the role. Use only the posting text, never outside knowledge about the company.
For each fact give "quote", the shortest phrase copied exactly from the posting that proves the value, and "value". If the posting does not state the fact, both are null. Most postings do not state every fact. Do not guess.

work_mode: remote, hybrid or on_site for this role. Tags such as "#LI-Hybrid" and the Workplace line count. "Office-first" is on_site. If the header names an office but the text offers this role remotely, use remote. "Flexible working" alone is null.
task_family: the main work of the role, not its department.
- data_engineering: data pipelines, warehouses and data platforms
- applied_ml: machine learning, AI engineering, data science
- backend: backend, full-stack and general software engineering
- frontend: web interfaces only. mobile: iOS or Android apps
- infrastructure: platform, cloud, DevOps, site reliability
- security: security engineering and operations
- analytics: data analysis and business intelligence
- research: scientific research
- product: product, project and program management
- design: product, visual and marketing design
- solutions: solutions, implementation, forward deployed and technical support engineering
- business: marketing, sales, finance, HR, legal, customer care and operations
- null for hardware, trades and anything else
seniority: use the title first (intern, junior = entry, senior). Staff, principal, lead, head, director, VP and anyone who manages people are lead. "Manager" in the title without a team to manage is not lead. With no level in the title, use the minimum years required: 0 to 1 is entry, 2 to 4 is mid, 5 or more is senior. No level and no years is null.
location_market: where the job is. turkiye, europe (also EMEA), north_america, asia_pacific, other_region, or global_remote when people in any country may apply. Null when the places are in more than one market or no place is given.
company_type: only if the text states it.
- startup: calls itself a startup, raised up to Series B, or has fewer than 100 people
- scaleup: calls itself a scale-up, raised Series C or later, or has 100 to 999 people
- enterprise: listed on a stock exchange, has 1,000 or more people, says it is large, or belongs to a large group
- public_research: university, public institute or non-profit laboratory
- "fast-growing", customer numbers and office counts do not count
language: two-letter code of the language the posting is written in. Quote any short phrase from it.`;

const normalize = (value: string) => value.normalize("NFKC").toLowerCase()
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();

/** True when the quote is really in the text. Case, spacing and quote marks may differ. */
export function quoteFound(quote: string, text: string): boolean {
  const wanted = normalize(quote);
  return wanted.length >= 2 && normalize(text).includes(wanted);
}

/** Keeps a value only when its quote is really in the posting. */
export function checkExtraction(raw: z.output<typeof extractionSchema>, text: string): ExtractedFeatures {
  const evidence: Record<string, string> = {};
  const checked = <V extends string>(name: string, { quote, value }: { quote: string | null; value: V | null }): V | null => {
    if (value === null || quote === null || !quoteFound(quote, text)) return null;
    evidence[name] = quote.trim();
    return value;
  };
  const language = raw.language.value?.trim().toLowerCase() ?? null;
  return {
    values: {
      work_mode: checked("work_mode", raw.work_mode),
      task_family: checked("task_family", raw.task_family),
      seniority: checked("seniority", raw.seniority),
      location_market: checked("location_market", raw.location_market),
      company_type: checked("company_type", raw.company_type),
      language: checked("language", { quote: raw.language.quote, value: language && /^[a-z]{2}$/.test(language) ? language : null }),
    },
    evidence,
  };
}

export async function extractFeatures(llm: Llm, postingText: string): Promise<ExtractedFeatures> {
  const text = postingText.slice(0, maxPostingText);
  // Thinking first gave fewer wrong levels in evaluation/extraction. It counts as output, so leave room.
  const raw = await llm.json({ instructions, data: { posting: text }, schema: extractionSchema, schemaName: "job_facts", maxTokens: 6_000, think: true });
  return checkExtraction(raw, text);
}

export const extractedFields = [...dimensions, "language"] as const;
