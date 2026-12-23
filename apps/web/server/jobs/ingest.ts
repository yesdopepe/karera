import type { Database } from "../db/client";
import { logger } from "../observability/logger";
import type { SafeFetch } from "../security/safe-fetch";
import type { BoardRegion } from "./boards";
import { readBoard } from "./feed";
import { enabledBoards, seedDefaultBoards, storeFeed, type StoredBoard } from "./store";

export const boardRef = (board: StoredBoard) => ({
  provider: board.provider, region: (board.region === "eu" ? "eu" : "global") as BoardRegion, slug: board.slug, company: board.company,
});

export type IngestSummary = { boards: number; ok: number; failed: number; seen: number; newVersions: number; closed: number };

/** Reads every enabled board. One broken board never stops the others. */
export async function ingestBoards(db: Database, options: { read?: SafeFetch; signal?: AbortSignal; concurrency?: number } = {}): Promise<IngestSummary> {
  await seedDefaultBoards(db);
  const boards = await enabledBoards(db);
  const summary: IngestSummary = { boards: boards.length, ok: 0, failed: 0, seen: 0, newVersions: 0, closed: 0 };
  const queue = boards.slice();
  await Promise.all(Array.from({ length: options.concurrency ?? 3 }, async () => {
    for (let board = queue.shift(); board; board = queue.shift()) {
      if (options.signal?.aborted) return;
      try {
        const feed = await readBoard(boardRef(board), options.read);
        const result = await storeFeed(db, board.id, feed);
        if (feed.status === "ok") summary.ok += 1; else summary.failed += 1;
        summary.seen += result.seen;
        summary.newVersions += result.newVersions;
        summary.closed += result.closed;
        logger.info("job_board_checked", { ...result, board: board.slug, provider: board.provider, feed: feed.status });
      } catch (error) {
        summary.failed += 1;
        logger.error("job_board_failed", { board: board.slug, provider: board.provider, error });
      }
    }
  }));
  options.signal?.throwIfAborted();
  if (boards.length && !summary.ok) throw new Error("No job board could be read");
  return summary;
}
