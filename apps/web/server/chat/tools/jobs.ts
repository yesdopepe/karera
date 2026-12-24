import { z } from "zod";

import { jobFilterSchema } from "../../jobs/filter";
import { dimensions, valueLabel } from "../../jobs/vocabulary";
import type { ChatJob } from "../contract";
import { count, defineTool, short, without, type ToolContext } from "./tool";

type JobCard = Awaited<ReturnType<ToolContext["caller"]["jobs"]["list"]>>["jobs"][number];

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

export const searchJobs = defineTool({
  name: "search_jobs",
  description: "Search the open jobs stored in Karera. They are ranked by what the person told Karera they prefer. The list is shown to the person as cards. "
    + "Put role words, a company or a city in `text`; every word must match, so use few words and prefer the filters. Set a filter only for something the person asked for. If nothing is found, search once more with fewer words or filters.",
  input: z.object({
    text: z.string().max(100).optional().describe("Role, company, skill or city, for example \"backend istanbul\". Leave out for the best matches overall."),
    view: filters.view.unwrap().optional().describe("\"saved\" or \"hidden\" to list jobs the person marked."),
    work_mode: filters.work_mode.unwrap().unwrap().optional(), task_family: filters.task_family.unwrap().unwrap().optional(),
    seniority: filters.seniority.unwrap().unwrap().optional(), location_market: filters.location_market.unwrap().unwrap().optional(),
    company_type: filters.company_type.unwrap().unwrap().optional(),
    language: filters.language.unwrap().unwrap().optional().describe("Two-letter code of the language the posting is written in."),
    limit: z.number().int().min(1).max(10).optional(),
  }).strict(),
  repeatable: true,
  running: ({ text }) => text ? `Searching jobs for “${short(text)}”` : "Searching jobs",
  async run({ caller }, { limit = 5, ...wanted }) {
    const filter = jobFilterSchema.parse(wanted);
    const page = await caller.jobs.list({ ...filter, cursor: null, limit });
    const query = new URLSearchParams(Object.entries(filter).flatMap(([key, value]) => value && !(key === "view" && value === "all") ? [[key, String(value)]] : []));
    const href = "/account/jobs" + (query.size ? "?" + query : "");
    return {
      label: page.total ? `Found ${count(page.total, "job")}${page.total > page.jobs.length ? `, showing the best ${page.jobs.length}` : ""}` : "Found no matching jobs",
      output: { searched_for: wanted, total: page.total, shown: page.jobs.map(forModel), ...(page.factFilter && page.unread ? { note: `${page.unread} more open jobs match the words, but their details are not read yet, so the filters leave them out.` } : {}) },
      shown: page.jobs.length ? { card: { type: "jobs", jobs: page.jobs.map(chatJob), total: page.total, href } } : {},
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
