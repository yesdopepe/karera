import { jobFilterSchema, type JobFilter } from "../../../server/jobs/filter";

type Params = Record<string, string | string[] | undefined>;
const blank = jobFilterSchema.parse({});
export const factFilters = ["work_mode", "task_family", "seniority", "location_market", "company_type", "language"] as const;

const one = (value: Params[string]) => typeof value === "string" ? value : undefined;

/** Reads the list's address. An unknown value is ignored, so an old link still opens. */
export function readFilter(params: Params): JobFilter {
  // Onboarding and saved chats link with a keyword and a place.
  const text = one(params.q) ?? [one(params.keyword), one(params.location)].filter(Boolean).join(" ");
  const filter: JobFilter = { ...blank, text: text.slice(0, 100).trim() };
  for (const name of ["view", ...factFilters] as const) {
    const parsed = jobFilterSchema.shape[name].safeParse(one(params[name]));
    if (parsed.success) Object.assign(filter, { [name]: parsed.data });
  }
  return filter;
}

export function filterQuery(filter: JobFilter): string {
  const params = new URLSearchParams();
  if (filter.text) params.set("q", filter.text);
  if (filter.view !== "all") params.set("view", filter.view);
  for (const name of factFilters) if (filter[name]) params.set(name, filter[name]);
  return params.size ? "?" + params.toString() : "";
}
