import { z } from "zod";

const features = z.strictObject({
  work_mode: z.enum(["remote", "hybrid", "on_site"]).nullable(),
  task_family: z.enum(["data_engineering", "applied_ml", "backend", "analytics", "research"]).nullable(),
  seniority: z.enum(["intern", "entry", "mid", "senior"]).nullable(),
  location_market: z.null(),
  company_type: z.null(),
});
export type Features = z.infer<typeof features>;

function uniqueMatch<T extends string>(text: string, rules: Record<T, RegExp>) {
  const matches = (Object.keys(rules) as T[]).filter(key => rules[key].test(text));
  return matches.length === 1 ? matches[0]! : null;
}

// Public listings have no structured market or company type. Leave unknowns neutral.
export function preferenceFeatures({ title, location }: { title: string; location: string | null }): Features {
  return {
    work_mode: uniqueMatch(location ?? "", {
      remote: /\bremote\b/i, hybrid: /\bhybrid\b/i, on_site: /\bon[- ]?site\b/i,
    }),
    task_family: uniqueMatch(title, {
      data_engineering: /\bdata engineer(?:ing)?\b/i,
      applied_ml: /\b(?:machine learning|ML) engineer\b/i,
      backend: /\bback[- ]?end\b/i,
      analytics: /\b(?:analytics|data analyst)\b/i,
      research: /\bresearch(?:er)?\b/i,
    }),
    seniority: uniqueMatch(title, {
      intern: /\bintern(?:ship)?\b/i, entry: /\b(?:junior|jr|entry[- ]level)\b/i,
      mid: /\bmid[- ]level\b/i, senior: /\b(?:senior|sr)\b/i,
    }),
    location_market: null,
    company_type: null,
  };
}

const questionId = z.string().max(64).regex(/^(category:[a-z_]+|priority:[a-z_]+:[a-z_]+)$/);
const choice = z.string().max(32).regex(/^[a-z_]+$/);
const answers = z.array(z.strictObject({ question_id: questionId, choice })).max(15);
const input = z.strictObject({ listings: z.array(features).min(2).max(50), answers });
export type RoundInput = z.infer<typeof input>;
const result = z.object({
  shortlist: z.array(z.object({ id: z.string(), score: z.number() })),
  next_question: z.object({
    id: questionId, text: z.string().min(1).max(250), choices: z.array(choice).min(2).max(8),
  }).nullable(),
});

// Limit proposals to dimensions represented on public boards. The service
// still scores by information gain and may fall back to its full bank.
const candidates = [
  "category:task_family", "category:work_mode", "category:seniority",
  "priority:work_mode:task_family", "priority:work_mode:seniority", "priority:task_family:seniority",
];

export async function requestRound(base: string, data: RoundInput) {
  const { listings, answers } = input.parse(data);
  const jobs = listings.map((features, index) => ({ id: String(index).padStart(2, "0"), features }));
  const response = await fetch(new URL("/v1/preferences/step", base), {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobs, state: { answers }, candidate_batch: { candidates } }),
  });
  if (!response.ok) throw new Error("Preference step failed");
  const { shortlist, next_question } = result.parse(await response.json());
  const order = shortlist.map(row => jobs.findIndex(job => job.id === row.id));
  if (order.length !== jobs.length || order.includes(-1) || new Set(order).size !== jobs.length) {
    throw new Error("Incomplete preference ranking");
  }
  // Beyond this set the prompts can concern fields unavailable in this view.
  const question = next_question && candidates.includes(next_question.id) ? next_question : null;
  return { order, question, answers };
}
