import { sql } from "drizzle-orm";
import { z } from "zod";

import { jobFilterSchema } from "../../jobs/filter";
import { foldText, searchTerms } from "../../jobs/search-text";
import { dimensions, isValueOf, languageLabel, valueLabel, valuesOf } from "../../jobs/vocabulary";
import type { ChatJob } from "../contract";
import { readShown } from "../shown";
import { count, defineTool, short, ToolProblem, without, type ToolContext } from "./tool";

type JobPage = Awaited<ReturnType<ToolContext["caller"]["jobs"]["list"]>>;
type JobCard = JobPage["jobs"][number];

const filters = jobFilterSchema.shape;
const facts = (job: Pick<JobCard, "facts">) => dimensions.flatMap((dimension) => job.facts?.[dimension] ? [valueLabel(dimension, job.facts[dimension])] : []).join(" · ");

export const chatJob = (job: JobCard): ChatJob => ({
  id: job.id, title: short(job.title, 160), company: short(job.company), location: job.location && short(job.location, 120), facts: facts(job),
  reason: job.reasons.filter(({ tone }) => tone === "for").slice(0, 2).map(({ text }) => text).join(". ") || null, closed: !job.active,
});

const forModel = (job: JobCard) => ({
  job_id: job.id, title: short(job.title, 160), company: short(job.company), location: job.location && short(job.location, 120), facts: facts(job) || "not read yet",
  why: job.reasons.map(({ tone, text }) => (tone === "for" ? "+ " : "- ") + text), mark: job.mark, open: job.active,
});

/** The same role at the same company, posted once for each place. */
type JobGroup = [JobCard, ...JobCard[]];
function grouped(jobs: readonly JobCard[]): JobGroup[] {
  const groups = new Map<string, JobGroup>();
  for (const job of jobs) {
    const key = JSON.stringify([foldText(job.title), foldText(job.company)]);
    const known = groups.get(key);
    if (known) known.push(job);
    else groups.set(key, [job]);
  }
  return [...groups.values()];
}

const placeOf = (job: JobCard) => job.location ? short(job.location, 120) : "Place not stated";
function chatGroup(jobs: JobGroup): ChatJob {
  const card = chatJob(jobs[0]);
  if (jobs.length === 1) return card;
  const names = [...new Set(jobs.map(placeOf))];
  return { ...card, location: names.slice(0, 3).join(" / ") + (names.length > 3 ? ` and ${count(names.length - 3, "more place")}` : ""), places: jobs.slice(0, 50).map((job) => ({ id: job.id, location: placeOf(job) })) };
}
const groupForModel = (jobs: JobGroup) => ({ ...forModel(jobs[0]), ...(jobs.length > 1 ? { same_job_in_other_places: jobs.slice(1, 10).map((job) => ({ job_id: job.id, location: placeOf(job) })) } : {}) });

type Filter = ReturnType<typeof jobFilterSchema.parse>;
const narrowing = ["work_mode", "task_family", "seniority", "location_market", "company_type"] as const;

/** "Europe", "On-site" or "Mid level" mean one of the values. A place that is not a market is a word to search for. */
function tidyFilters(value: Record<string, unknown>): Record<string, unknown> {
  const next = { ...value };
  for (const dimension of narrowing) {
    const given = next[dimension];
    if (typeof given !== "string" || isValueOf(dimension, given)) continue;
    const word = foldText(given);
    const [, meant] = searchTerms(given).flatMap(({ facts: known }) => known).find(([name]) => name === dimension) ?? [];
    const match = valuesOf(dimension).find((item) => foldText(item) === word || foldText(item.replaceAll("_", " ")) === word || foldText(valueLabel(dimension, item)) === word) ?? meant;
    if (match) next[dimension] = match;
    else if (dimension === "location_market") {
      delete next[dimension];
      if (!foldText(String(next.text ?? "")).includes(word)) next.text = [next.text, given].filter(Boolean).join(" ").slice(0, 100);
    }
  }
  return next;
}

/** What to give up first when nothing matches everything: least often stated in a posting, and least often what the person means. */
const givenUpFirst = ["company_type", "language", "seniority", "task_family", "work_mode", "location_market"] as const;

const namedFilter = (filter: Filter, key: typeof givenUpFirst[number]) => key === "language" ? `posting in ${languageLabel(filter.language ?? "")}` : valueLabel(key, filter[key] ?? "");

/** A search that is only a little too narrow answers with the nearest jobs and says what it left out, instead of nothing. */
async function nearest(list: (filter: Filter) => Promise<JobPage>, filter: Filter): Promise<{ filter: Filter; page: JobPage; leftOut: string[] } | null> {
  const set = givenUpFirst.filter((key) => filter[key]);
  const named = (key: typeof givenUpFirst[number]) => namedFilter(filter, key);
  const without = (keys: readonly (typeof givenUpFirst)[number][]): Filter => ({ ...filter, ...Object.fromEntries(keys.map((key) => [key, null])) });
  // Without words, a dropped filter could leave a list that has nothing to do with the request.
  if (set.length > 1 || (set.length && filter.text)) {
    for (const key of set) {
      const page = await list(without([key]));
      if (page.total) return { filter: without([key]), page, leftOut: [named(key)] };
    }
  }
  const terms = searchTerms(filter.text);
  if (terms.length < 3) return null;
  const known: string[] = [];
  const unknown: string[] = [];
  for (const { typed } of terms) ((await list(jobFilterSchema.parse({ text: typed, view: filter.view }))).total ? known : unknown).push(typed);
  // Most of the words must stay. "Nurse in Ankara" must not become every job in Ankara.
  if (!unknown.length || known.length <= unknown.length) return null;
  for (const [next, leftOut] of [[{ ...filter, text: known.join(" ") }, unknown], [{ ...without(set), text: known.join(" ") }, [...unknown, ...set.map(named)]]] as const) {
    const page = await list(next);
    if (page.total) return { filter: next, page, leftOut: [...leftOut] };
  }
  return null;
}

/** Jobs that match the words, while the facts for the filters are not read from the posting yet. One word alone says too little. */
async function notReadYet(list: (filter: Filter) => Promise<JobPage>, filter: Filter, unread: number): Promise<{ filter: Filter; page: JobPage; unchecked: string[] } | null> {
  if (!unread || searchTerms(filter.text).length < 2) return null;
  const set = givenUpFirst.filter((key) => filter[key]);
  const words: Filter = { ...filter, ...Object.fromEntries(set.map((key) => [key, null])) };
  const page = await list(words);
  const jobs = page.jobs.filter((job) => !job.facts);
  return jobs.length ? { filter: words, page: { ...page, jobs, total: unread }, unchecked: set.map((key) => namedFilter(filter, key)) } : null;
}

export const searchJobs = defineTool({
  name: "search_jobs",
  description: "Search the open jobs stored in Karera. They are ranked by what the person told Karera they prefer. The list is shown to the person as cards. "
    + "Put role words, a company or a city in `text`: at most four words, and never the same thing as a filter. Titles, companies and places are searched, not the text of the posting, so leave skills out. "
    + "Set a filter only for something the person asked for. When nothing matches everything, the nearest jobs are returned and `left_out` says what they do not match: tell the person.",
  input: z.object({
    text: z.string().max(100).optional().describe("Role, company or city, for example \"backend istanbul\". Leave out for the best matches overall."),
    view: filters.view.unwrap().optional().describe("\"saved\" or \"hidden\" to list jobs the person marked."),
    work_mode: filters.work_mode.unwrap().unwrap().optional(), task_family: filters.task_family.unwrap().unwrap().optional(),
    seniority: filters.seniority.unwrap().unwrap().optional(), location_market: filters.location_market.unwrap().unwrap().optional(),
    company_type: filters.company_type.unwrap().unwrap().optional(),
    language: filters.language.unwrap().unwrap().optional().describe("Two-letter code of the language the posting is written in."),
    limit: z.number().int().min(1).max(10).optional(),
  }).strict(),
  tidy: tidyFilters,
  repeatable: true,
  running: ({ text }) => text ? `Searching jobs for “${short(text)}”` : "Searching jobs",
  async run({ caller }, { limit = 5, ...wanted }) {
    const asked = jobFilterSchema.parse(wanted);
    // More than are shown, so that one role in many places does not fill the list.
    const list = (filter: Filter) => caller.jobs.list({ ...filter, cursor: null, limit: limit * 5 });
    const first = await list(asked);
    const unread = first.total ? null : await notReadYet(list, asked, first.factFilter ? first.unread : 0);
    const near = first.total || unread ? null : await nearest(list, asked);
    const { page, filter } = unread ?? near ?? { page: first, filter: asked };
    const groups = grouped(page.jobs);
    // Every posting was read, so the number of different jobs is known.
    const total = page.total === page.jobs.length ? groups.length : page.total;
    const jobs = groups.slice(0, limit);
    const query = new URLSearchParams(Object.entries(filter).flatMap(([key, value]) => value && !(key === "view" && value === "all") ? [[key, String(value)]] : []));
    const href = "/account/jobs" + (query.size ? "?" + query : "");
    const found = `ound ${count(total, "job")}${total > jobs.length ? `, showing the best ${jobs.length}` : ""}`;
    return {
      label: !page.total ? "Found no matching jobs" : near ? `Nothing matches everything. Without ${near.leftOut.map((item) => `“${short(item, 40)}”`).join(" and ")}, f${found}` : `F${found}${unread ? ` by title, company and place` : ""}`,
      output: {
        searched_for: wanted, total, shown: jobs.map(groupForModel),
        ...(near ? { left_out: near.leftOut, note_on_left_out: "No job matches the whole request. These match everything except what is in left_out." } : {}),
        ...(unread ? { not_checked: unread.unchecked, note_on_not_checked: "These jobs match the words. Karera has not read their details yet, so it does not know whether the points in not_checked fit. Say so shortly when it matters." } : {}),
        ...(page.factFilter && page.unread ? { note: `${page.unread} more open jobs match the words, but their details are not read yet, so the filters leave them out.` } : {}),
      },
      shown: jobs.length ? { card: { type: "jobs", jobs: jobs.map(chatGroup), total, href } } : {},
    };
  },
});

export const showJobs = defineTool({
  name: "show_jobs",
  description: "Replace the job cards of this answer with the jobs you recommend, best first. Call it before your answer whenever you name a best match, put jobs in an order or rule some out, so that the cards say the same as you. "
    + "Give only job_ids that a search in this chat returned, and leave out the jobs you advise against.",
  input: z.object({ job_ids: z.array(z.uuid()).min(1).max(10) }).strict(),
  repeatable: true,
  running: () => "Putting the jobs in order",
  async run({ db, turnId }, { job_ids }) {
    const { rows } = await db.execute<{ shown: unknown; here: boolean }>(sql`
      select s.shown, s.turn_id = ${turnId}::uuid as here from conversation_steps s join conversation_turns t on t.id = s.turn_id
      where t.conversation_id = (select conversation_id from conversation_turns where id = ${turnId}::uuid) and s.shown -> 'card' ->> 'type' = 'jobs'
      order by t.position desc, s.position desc limit 40`);
    const cards = rows.flatMap(({ shown, here }) => { const { card } = readShown(shown); return card?.type === "jobs" ? [{ card, here }] : []; });
    const known = new Map<string, ChatJob>();
    for (const job of cards.flatMap(({ card }) => card.jobs)) for (const id of [job.id, ...(job.places ?? []).map((place) => place.id)]) if (!known.has(id)) known.set(id, job);
    const strange = job_ids.filter((id) => !known.has(id));
    if (strange.length) throw new ToolProblem("Only jobs from a search in this chat can be shown.");
    // Two places of one job are one card.
    const jobs = [...new Map(job_ids.map((id) => { const job = known.get(id)!; return [job.id, job] as const; })).values()];
    const { rows: open } = await db.execute<{ id: string }>(sql`select id from jobs where is_active and id = any(${sql.param(jobs.map(({ id }) => id))}::uuid[])`);
    const now = jobs.map((job) => ({ ...job, closed: !open.some(({ id }) => id === job.id) }));
    // The way to the whole list stays.
    const search = cards.find(({ here }) => here)?.card;
    return {
      label: jobs.length === 1 ? `Chose ${short(jobs[0]!.title)} at ${short(jobs[0]!.company)}` : `Put ${count(jobs.length, "job")} in order, best first`,
      output: { on_screen_in_this_order: now.map(({ id, title, company, closed }) => ({ job_id: id, title, company, open: !closed })) },
      shown: { card: { type: "jobs", jobs: now, total: Math.max(search?.total ?? 0, now.length), href: search?.href ?? "/account/jobs" } },
    };
  },
});

export const readJob = defineTool({
  name: "read_job",
  description: "Read one stored job posting in full, to answer questions about it or compare it with the person's CV. Needs a job_id from a search.",
  input: z.object({ job_id: z.uuid() }).strict(),
  outside: true, repeatable: true, remember: without("posting_text", "note"),
  running: () => "Reading the job posting",
  async run({ caller }, { job_id }) {
    const job = await caller.jobs.get({ jobId: job_id });
    return {
      label: `Read the posting for ${short(job.title)} at ${short(job.company)}`,
      output: {
        ...forModel(job), department: job.department, commitment: job.commitment, language: job.language, not_stated: job.missing,
        last_seen_open: job.fetchedAt, posting_text: job.description.slice(0, 7_000), ...(job.description.length > 7_000 ? { note: "Only the first part of the posting is included." } : {}),
      },
      shown: { sources: [{ label: `${short(job.company)} posting`, url: job.url }] },
    };
  },
});

export const markJob = defineTool({
  name: "mark_job",
  description: "Save a job for later, hide it from the list, or clear the mark.",
  input: z.object({ job_id: z.uuid(), mark: z.enum(["saved", "hidden", "none"]) }).strict(),
  guarded: true, repeatable: true,
  running: () => "Updating the job",
  async run({ caller }, { job_id, mark }) {
    const job = await caller.jobs.get({ jobId: job_id });
    await caller.jobs.mark({ jobId: job_id, mark: mark === "none" ? null : mark });
    const name = `${short(job.title)} at ${short(job.company)}`;
    return { label: mark === "saved" ? `Saved ${name}` : mark === "hidden" ? `Hid ${name}` : `Cleared the mark on ${name}`, output: { done: true, job: name, mark } };
  },
});
