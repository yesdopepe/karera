import { eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../db/client";
import { jobBoards } from "../db/schema";
import { loadPreferences, type PreferenceState } from "../preferences/store";
import { boardPage, type BoardProvider } from "./boards";
import { extractionVersion } from "./extract";
import { boardRef } from "./ingest";
import { jobReasons, missingFacts, type Reason } from "./reasons";
import { searchTerms } from "./search-text";
import { dimensions, valuesOf, type JobFeatureValues } from "./vocabulary";

export const jobFilterSchema = z.object({
  text: z.string().max(100).default(""),
  view: z.enum(["all", "saved", "hidden"]).default("all"),
  work_mode: z.enum(valuesOf("work_mode")).nullable().default(null),
  task_family: z.enum(valuesOf("task_family")).nullable().default(null),
  seniority: z.enum(valuesOf("seniority")).nullable().default(null),
  location_market: z.enum(valuesOf("location_market")).nullable().default(null),
  company_type: z.enum(valuesOf("company_type")).nullable().default(null),
  language: z.string().regex(/^[a-z]{2}$/).nullable().default(null),
}).strict();
export type JobFilter = z.output<typeof jobFilterSchema>;

const cursorSchema = z.object({ s: z.string().regex(/^-?\d+(?:\.\d+)?$/), d: z.string().regex(/^[\d :.+-]{10,40}$/), i: z.uuid() }).strict();
export const jobListInput = jobFilterSchema.extend({
  cursor: z.string().max(400).nullable().default(null),
  limit: z.number().int().min(1).max(100).default(25),
}).strict();

export type JobMark = "saved" | "hidden";
export type JobCard = {
  id: string; title: string; company: string; location: string | null; provider: BoardProvider; postedAt: string | null;
  active: boolean; mark: JobMark | null; facts: JobFeatureValues | null; reasons: Reason[];
};
export type JobPage = {
  jobs: JobCard[]; nextCursor: string | null; total: number;
  /** Open jobs in this search whose facts are not read yet. A fact filter leaves them out. */
  unread: number; factFilter: boolean;
};

type Row = {
  id: string; title: string | null; company_name: string | null; location: string | null; source: string; posted_at: string | null; is_active: boolean;
  mark: JobMark | null; fit: number | null; score: string; sort_date: string; read: boolean;
  work_mode: string | null; task_family: string | null; seniority: string | null; location_market: string | null; company_type: string | null;
};

/** How much one standard deviation of profile fit counts next to the learned weights. */
const fitWeight = 0.6;

const like = (term: string) => "%" + term.replace(/[\\%_]/g, "\\$&") + "%";

function parts(userId: string, state: Pick<PreferenceState, "profileId" | "weights">) {
  const weights = JSON.stringify(state.weights);
  const score = sql.join(dimensions.map((dimension) =>
    sql`coalesce((w.value ->> (${dimension + ":"} || f.${sql.identifier(dimension)}))::float8, 0)`), sql` + `);
  return {
    // A fact the posting does not state adds nothing, for or against.
    score: sql`round((${score} + ${fitWeight} * coalesce(m.fit, 0))::numeric, 6)`,
    from: sql`from jobs j
      cross join (select ${weights}::jsonb as value) w
      left join job_features f on f.job_version_id = j.current_version_id and f.extraction_version = ${extractionVersion} and f.status = 'ok'
      left join (
        select job_id, (score - avg(score) over ()) / nullif(stddev_pop(score) over (), 0) as fit
        from profile_matches where candidate_profile_id = ${state.profileId}::uuid
      ) m on m.job_id = j.id
      left join job_marks k on k.job_id = j.id and k.user_id = ${userId}`,
  };
}

function conditions(filter: JobFilter): { base: SQL; facts: SQL | null } {
  const base = [
    // A saved job stays visible after it closes. Everything else lists open jobs only.
    filter.view === "saved" ? sql`k.mark = 'saved'` : filter.view === "hidden" ? sql`j.is_active and k.mark = 'hidden'` : sql`j.is_active and k.mark is distinct from 'hidden'`,
    ...searchTerms(filter.text).map((group) => sql`(${sql.join(group.map((term) => sql`j.search_text like ${like(term)}`), sql` or `)})`),
  ];
  const facts = [
    ...dimensions.flatMap((dimension) => filter[dimension] ? [sql`f.${sql.identifier(dimension)} = ${filter[dimension]}`] : []),
    ...(filter.language ? [sql`f.language = ${filter.language}`] : []),
  ];
  return { base: sql.join(base, sql` and `), facts: facts.length ? sql.join(facts, sql` and `) : null };
}

function readCursor(value: string | null) {
  if (!value) return null;
  try { return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8"))); } catch { return null; }
}

const factsOf = (row: Row): JobFeatureValues | null => row.read ? Object.fromEntries(dimensions.map((dimension) => [dimension, row[dimension]])) as JobFeatureValues : null;

const card = (row: Row, state: PreferenceState): JobCard => {
  const facts = factsOf(row);
  return {
    id: row.id, title: row.title ?? "Untitled role", company: row.company_name ?? "Unknown company", location: row.location, provider: row.source as BoardProvider,
    postedAt: row.posted_at && new Date(row.posted_at).toISOString(), active: row.is_active, mark: row.mark, facts,
    reasons: jobReasons(facts, state.weights, state.answers, row.fit),
  };
};

const columns = sql`j.id, j.title, j.company_name, j.location, j.source, j.posted_at, j.is_active, k.mark, m.fit::float8 as fit, f.id is not null as read,
  f.work_mode, f.task_family, f.seniority, f.location_market, f.company_type`;

/** The ranked list: learned weights, then closeness to the approved profile, then the newest. */
export async function listJobs(db: Database, userId: string, input: z.output<typeof jobListInput>): Promise<JobPage> {
  const state = await loadPreferences(db, userId);
  const { score, from } = parts(userId, state);
  const { base, facts } = conditions(input);
  const cursor = readCursor(input.cursor);
  const [page, counts] = await Promise.all([
    db.execute<Row>(sql`
      select * from (select ${columns}, ${score} as score, coalesce(j.posted_at, j.first_seen_at) as sort_date ${from}
        where ${facts ? sql`${base} and ${facts}` : base}) ranked
      ${cursor ? sql`where (score, sort_date, id) < (${cursor.s}::numeric, ${cursor.d}::timestamptz, ${cursor.i}::uuid)` : sql``}
      order by score desc, sort_date desc, id desc limit ${input.limit + 1}`),
    db.execute<{ total: number; unread: number }>(sql`
      select ${facts ? sql`count(*) filter (where ${facts})` : sql`count(*)`}::int as total, count(*) filter (where f.id is null)::int as unread
      ${from} where ${base}`),
  ]);
  const rows = page.rows.slice(0, input.limit);
  const last = page.rows.length > input.limit ? rows.at(-1) : undefined;
  return {
    jobs: rows.map((row) => card(row, state)), factFilter: facts !== null,
    total: counts.rows[0]?.total ?? 0, unread: counts.rows[0]?.unread ?? 0,
    nextCursor: last ? Buffer.from(JSON.stringify({ s: last.score, d: String(last.sort_date), i: last.id })).toString("base64url") : null,
  };
}

export type JobDetail = JobCard & {
  url: string; department: string | null; commitment: string | null; description: string;
  fetchedAt: string; checkedAt: string; firstSeenAt: string; boardUrl: string | null; evidence: Record<string, string>; language: string | null; missing: string[];
};

const content = z.object({
  department: z.string().nullish(), team: z.string().nullish(), commitment: z.string().nullish(), description: z.string().default(""),
});

export async function readJob(db: Database, userId: string, jobId: string): Promise<JobDetail | null> {
  const state = await loadPreferences(db, userId);
  const { from } = parts(userId, state);
  const { rows: [row] } = await db.execute<Row & {
    canonical_url: string; normalized: unknown; fetched_at: string; last_seen_at: string; first_seen_at: string; evidence: Record<string, string> | null; language: string | null; board_id: string | null;
  }>(sql`
    select ${columns}, '0' as score, '' as sort_date, j.canonical_url, v.normalized, v.updated_at as fetched_at, j.last_seen_at, j.first_seen_at, f.evidence, f.language, j.board_id
    ${from} left join job_versions v on v.id = j.current_version_id where j.id = ${jobId}::uuid`);
  if (!row) return null;
  const parsed = content.safeParse(row.normalized);
  const text = parsed.success ? parsed.data : null;
  const [board] = row.board_id ? await db.select().from(jobBoards).where(eq(jobBoards.id, row.board_id)).limit(1) : [];
  const base = card(row, state);
  return {
    ...base, url: row.canonical_url, department: text?.department ?? text?.team ?? null, commitment: text?.commitment ?? null, description: text?.description ?? "",
    fetchedAt: new Date(row.last_seen_at).toISOString(), checkedAt: new Date(board?.lastSucceededAt ?? row.last_seen_at).toISOString(), firstSeenAt: new Date(row.first_seen_at).toISOString(),
    boardUrl: board ? boardPage(boardRef(board)) : null, evidence: row.evidence ?? {}, language: row.language, missing: base.facts ? missingFacts(base.facts) : [],
  };
}

/** Saves, hides or clears a job for one person. False when the job does not exist. */
export async function markJob(db: Database, userId: string, jobId: string, mark: JobMark | null): Promise<boolean> {
  if (mark === null) {
    await db.execute(sql`delete from job_marks where user_id = ${userId} and job_id = ${jobId}::uuid`);
    return true;
  }
  const result = await db.execute(sql`
    insert into job_marks (user_id, job_id, mark) select ${userId}, id, ${mark} from jobs where id = ${jobId}::uuid
    on conflict (user_id, job_id) do update set mark = excluded.mark, updated_at = now()`);
  return result.rowCount === 1;
}
