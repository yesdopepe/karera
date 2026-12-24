import { eq, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { jobBoards, profileEmbeddings } from "../db/schema";
import { claimUsage } from "../llm/usage";
import { logger } from "../observability/logger";
import { profileIdFor } from "../preferences/store";
import { enqueue } from "../queue/client";
import type { SafeFetch } from "../security/safe-fetch";
import { boardPage, parseBoardUrl, providerName } from "./boards";
import { extractionVersion } from "./extract";
import { readBoard, readBoardCompany } from "./feed";
import { boardRef } from "./ingest";
import { forgetMatch } from "./match";
import { approvedProfileText } from "./profile-text";
import { findBoard, storeFeed } from "./store";

export type JobSources = {
  openJobs: number; boards: number; checkedAt: string | null; languages: string[];
  listed: { id: string; company: string; provider: string; url: string; openJobs: number; checkedAt: string | null; status: "ok" | "waiting" | "failed" }[];
};

export async function jobSources(db: Database): Promise<JobSources> {
  const [totals, boards, languages] = await Promise.all([
    db.execute<{ count: number }>(sql`select count(*)::int as count from jobs where is_active`),
    db.select().from(jobBoards).where(eq(jobBoards.enabled, true)).orderBy(jobBoards.company, jobBoards.id),
    db.execute<{ language: string }>(sql`select f.language from job_features f join jobs j on j.current_version_id = f.job_version_id
      where j.is_active and f.extraction_version = ${extractionVersion} and f.language is not null group by 1 order by count(*) desc limit 12`),
  ]);
  const times = boards.flatMap((board) => board.lastSucceededAt ? [board.lastSucceededAt.getTime()] : []);
  return {
    openJobs: totals.rows[0]?.count ?? 0, boards: boards.length, languages: languages.rows.map((row) => row.language),
    checkedAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    listed: boards.map((board) => ({
      id: board.id, company: board.company, provider: providerName(board.provider), url: boardPage(boardRef(board)), openJobs: board.openJobs,
      checkedAt: board.lastSucceededAt?.toISOString() ?? null,
      status: board.lastStatus === "ok" ? "ok" as const : board.lastStatus ? "failed" as const : "waiting" as const,
    })),
  };
}

export type ProfileFit = "ready" | "updating" | "no_facts";

/** Starts a new comparison when the approved profile changed since the last one. */
export async function profileFit(db: Database, userId: string, start: typeof enqueue = enqueue): Promise<ProfileFit> {
  const profileId = await profileIdFor(db, userId);
  const profile = await approvedProfileText(db, profileId);
  const [stored] = await db.select({ hash: profileEmbeddings.textHash }).from(profileEmbeddings).where(eq(profileEmbeddings.candidateProfileId, profileId)).limit(1);
  if (!profile) {
    // The facts were withdrawn. Stop using them now, not when the worker gets to it.
    if (stored) await forgetMatch(db, profileId);
    return "no_facts";
  }
  if (stored?.hash === profile.hash) return "ready";
  try {
    await start("jobs.match", { profileId }, { key: profileId });
  } catch (error) {
    logger.error("job_match_not_queued", { error });
  }
  return "updating";
}

export type AddedBoard = { status: "added" | "known"; company: string; openJobs: number };
export class BoardError extends Error {
  constructor(readonly code: "bad_link" | "limit_reached" | "not_found" | "unavailable" | "empty") {
    super("Board not added: " + code);
    this.name = "BoardError";
  }
}

/** Adds a board from a pasted link after reading it once. Its jobs are there when this returns. */
export async function addBoard(db: Database, userId: string, link: string, options: { read?: SafeFetch; start?: typeof enqueue } = {}): Promise<AddedBoard> {
  const ref = parseBoardUrl(link);
  if (!ref) throw new BoardError("bad_link");
  const known = await findBoard(db, ref);
  if (known?.enabled && known.lastStatus === "ok") return { status: "known", company: known.company, openJobs: known.openJobs };
  if (!await claimUsage(db, userId, { purpose: "job-board", limit: 10, windowSeconds: 3_600 })) throw new BoardError("limit_reached");
  const company = known?.company ?? await readBoardCompany(ref, options.read);
  const feed = await readBoard({ ...ref, company }, options.read);
  if (feed.status !== "ok") throw new BoardError(feed.status);
  if (!feed.postings.length) throw new BoardError("empty");
  await db.insert(jobBoards).values({ provider: ref.provider, region: ref.region, slug: ref.slug, company, addedByUserId: userId }).onConflictDoNothing();
  const board = await findBoard(db, ref);
  // An operator switched this board off. Do not turn it back on from a form.
  if (!board?.enabled) throw new BoardError("unavailable");
  await storeFeed(db, board.id, feed);
  try {
    await (options.start ?? enqueue)("jobs.enrich", {}, { key: "enrich" });
  } catch (error) {
    // The schedule picks the new jobs up later.
    logger.error("job_enrichment_not_queued", { error });
  }
  return { status: "added", company, openJobs: feed.postings.length };
}
