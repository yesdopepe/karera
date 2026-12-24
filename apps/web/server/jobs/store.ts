import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { companies, jobBoards } from "../db/schema";
import { seedBoards } from "./boards";
import type { BoardFeed } from "./feed";
import { captureVersion } from "./posting";
import { foldText } from "./search-text";

export type StoredBoard = typeof jobBoards.$inferSelect;
export type StoreResult = { status: "stored" | "stale" | "missing_board"; seen: number; newVersions: number; closed: number };

/** Rows per statement. Keeps one feed to a few statements without huge parameters. */
const batchSize = 100;
/** A board that has been gone this many checks in a row has closed its roles. */
const checksBeforeClosing = 3;

/** Adds the default boards once. A board an operator switched off stays off. */
export async function seedDefaultBoards(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    const known = new Set((await tx.select({ provider: jobBoards.provider, region: jobBoards.region, slug: jobBoards.slug })
      .from(jobBoards)).map((row) => [row.provider, row.region, row.slug].join(":")));
    for (const board of seedBoards) {
      if (known.has([board.provider, board.region, board.slug].join(":"))) continue;
      const [company] = await tx.insert(companies)
        .values({ name: board.company, normalizedDomain: board.domain, websiteUrl: "https://" + board.domain })
        .onConflictDoUpdate({ target: companies.normalizedDomain, set: { normalizedDomain: board.domain } })
        .returning({ id: companies.id });
      await tx.insert(jobBoards).values({
        provider: board.provider, region: board.region, slug: board.slug, company: board.company, companyId: company?.id,
      }).onConflictDoNothing();
    }
  });
}

/**
 * Saves one feed. Safe to repeat and to run twice at once: the board row is
 * locked, and an older read never overwrites a newer one.
 */
export async function storeFeed(db: Database, boardId: string, feed: BoardFeed): Promise<StoreResult> {
  return db.transaction(async (tx) => {
    const [board] = await tx.select().from(jobBoards).where(eq(jobBoards.id, boardId)).for("update");
    const none = { seen: 0, newVersions: 0, closed: 0 };
    if (!board) return { status: "missing_board", ...none };
    const fetchedAt = new Date(feed.fetchedAt);
    if (board.lastCheckedAt && board.lastCheckedAt >= fetchedAt) return { status: "stale", ...none };

    if (feed.status !== "ok") {
      const failureCount = board.failureCount + 1;
      // An outage says nothing about the jobs. A board that stays gone does.
      const gone = feed.status === "not_found" && board.lastStatus === "not_found" && failureCount >= checksBeforeClosing;
      const closed = gone ? await closeJobs(tx, boardId, [], fetchedAt) : 0;
      await tx.update(jobBoards).set({
        lastCheckedAt: fetchedAt, lastStatus: feed.status, updatedAt: new Date(),
        // Count only consecutive answers of the same kind.
        failureCount: board.lastStatus === feed.status ? failureCount : 1,
        ...(gone ? { openJobs: 0 } : {}),
      }).where(eq(jobBoards.id, boardId));
      return { status: "stored", seen: 0, newVersions: 0, closed };
    }

    let newVersions = 0;
    // A stable order keeps concurrent writers from waiting on each other.
    const postings = feed.postings.slice().sort((a, b) => a.sourceJobId < b.sourceJobId ? -1 : 1);
    for (let start = 0; start < postings.length; start += batchSize) {
      const rows = JSON.stringify(postings.slice(start, start + batchSize).map((posting) => ({
        source_job_id: posting.sourceJobId, url: posting.url, posted_at: posting.postedAt, content_hash: posting.contentHash,
        title: posting.content.title, company: posting.content.company, location: posting.content.location,
        search_text: foldText([posting.content.title, posting.content.company, posting.content.location, posting.content.department,
          posting.content.team, posting.content.workplaceType].filter(Boolean).join(" ")),
        normalized: { ...posting.content, sourceEndpoint: feed.endpoint },
      })));
      const input = sql`jsonb_to_recordset(${rows}::jsonb) as r(source_job_id text, url text, posted_at timestamptz,
        content_hash text, title text, company text, location text, search_text text, normalized jsonb)`;
      await tx.execute(sql`
        insert into jobs (source, source_job_id, canonical_url, board_id, company_id, title, company_name, location, search_text,
          posted_at, first_seen_at, last_seen_at, is_active)
        select ${board.provider}, r.source_job_id, r.url, ${boardId}::uuid, ${board.companyId}::uuid, r.title, r.company, r.location,
          r.search_text, r.posted_at, ${feed.fetchedAt}::timestamptz, ${feed.fetchedAt}::timestamptz, true
        from ${input}
        on conflict (source, source_job_id) do update set
          canonical_url = excluded.canonical_url, board_id = excluded.board_id, company_id = coalesce(excluded.company_id, jobs.company_id),
          title = excluded.title, company_name = excluded.company_name, location = excluded.location,
          search_text = excluded.search_text, posted_at = excluded.posted_at,
          last_seen_at = excluded.last_seen_at, is_active = true, updated_at = now()`);
      const versions = await tx.execute<{ inserted: boolean }>(sql`
        insert into job_versions (job_id, fetched_at, content_hash, raw_content, normalized, extraction_version)
        select j.id, ${feed.fetchedAt}::timestamptz, r.content_hash, r.normalized::text, r.normalized, ${captureVersion}
        from ${input} join jobs j on j.source = ${board.provider} and j.source_job_id = r.source_job_id
        on conflict (job_id, content_hash) do update set updated_at = excluded.fetched_at
        returning (xmax = 0) as inserted`);
      newVersions += versions.rows.filter((row) => row.inserted).length;
      await tx.execute(sql`
        update jobs j set current_version_id = v.id
        from ${input} join job_versions v on v.content_hash = r.content_hash
        where j.id = v.job_id and j.source = ${board.provider} and j.source_job_id = r.source_job_id
          and j.current_version_id is distinct from v.id`);
    }
    const closed = await closeJobs(tx, boardId, feed.listedIds, fetchedAt);
    await tx.update(jobBoards).set({
      lastCheckedAt: fetchedAt, lastSucceededAt: fetchedAt, lastStatus: "ok", failureCount: 0,
      openJobs: postings.length, updatedAt: new Date(),
    }).where(eq(jobBoards.id, boardId));
    return { status: "stored", seen: postings.length, newVersions, closed };
  });
}

async function closeJobs(tx: Pick<Database, "execute">, boardId: string, stillListed: string[], fetchedAt: Date): Promise<number> {
  const result = await tx.execute(sql`
    update jobs set is_active = false, updated_at = now()
    where board_id = ${boardId}::uuid and is_active and last_seen_at < ${fetchedAt.toISOString()}::timestamptz
      and not (source_job_id = any(select jsonb_array_elements_text(${JSON.stringify(stillListed)}::jsonb)))`);
  return result.rowCount ?? 0;
}

export function enabledBoards(db: Database): Promise<StoredBoard[]> {
  return db.select().from(jobBoards).where(eq(jobBoards.enabled, true)).orderBy(jobBoards.provider, jobBoards.slug);
}

export async function findBoard(db: Database, ref: { provider: StoredBoard["provider"]; region: string; slug: string }) {
  const [board] = await db.select().from(jobBoards)
    .where(and(eq(jobBoards.provider, ref.provider), eq(jobBoards.region, ref.region), eq(jobBoards.slug, ref.slug))).limit(1);
  return board ?? null;
}
