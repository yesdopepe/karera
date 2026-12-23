import { safeFetch, SafeFetchError, type SafeFetch } from "../security/safe-fetch";
import { boardEndpoint, boardPage, type BoardRef } from "./boards";
import { htmlToText } from "./html-text";
import { normalizePosting, providerJobId, type JobPosting } from "./posting";

export type BoardFeed =
  | {
    status: "ok"; endpoint: string; fetchedAt: string; postings: JobPosting[];
    /** Every id the provider listed, including rows we could not use. */
    listedIds: string[]; rejected: number;
  }
  | { status: "not_found" | "unavailable"; fetchedAt: string };

const maxRows = 5_000;
const boardHosts = new Set(["boards-api.greenhouse.io", "api.lever.co", "api.eu.lever.co", "jobs.lever.co", "jobs.eu.lever.co"]);
const allowHost = (host: string) => boardHosts.has(host);

/**
 * Reads one complete public feed. A feed that is cut short or malformed counts
 * as unavailable: closing jobs from an incomplete list would be wrong.
 */
export async function readBoard(board: BoardRef & { company: string }, read: SafeFetch = safeFetch): Promise<BoardFeed> {
  const endpoint = boardEndpoint(board);
  try {
    const document = await read(endpoint, { maxBytes: 40_000_000, timeoutMs: 90_000, contentTypes: /^application\/json\b/, allowHost });
    const body = JSON.parse(document.text) as { jobs?: unknown; meta?: { total?: unknown } } | unknown[] | null;
    const greenhouse = board.provider === "greenhouse";
    const rows = greenhouse && body && !Array.isArray(body) ? body.jobs : body;
    if (!Array.isArray(rows) || rows.length > maxRows) throw new Error("Unexpected feed");
    const total = body && !Array.isArray(body) ? body.meta?.total : undefined;
    if (typeof total === "number" && total > rows.length) throw new Error("Incomplete feed");

    const postings = new Map<string, JobPosting>();
    const listed = new Set<string>();
    for (const row of rows) {
      const id = providerJobId(board, row);
      if (!id) continue;
      listed.add(board.slug + ":" + id);
      const posting = normalizePosting(board, board.company, row);
      // The provider's first row wins, so a repeated id is stable between runs.
      if (posting && !postings.has(posting.sourceJobId)) postings.set(posting.sourceJobId, posting);
    }
    if (rows.length && !postings.size) throw new Error("No usable rows");
    return {
      status: "ok", endpoint, fetchedAt: document.fetchedAt, postings: [...postings.values()],
      listedIds: [...listed], rejected: rows.length - postings.size,
    };
  } catch (error) {
    const missing = error instanceof SafeFetchError && (error.status === 404 || error.status === 410);
    return { status: missing ? "not_found" : "unavailable", fetchedAt: new Date().toISOString() };
  }
}

/** The employer's own name for its board. Falls back to the board name in the link. */
export async function readBoardCompany(board: BoardRef, read: SafeFetch = safeFetch): Promise<string> {
  const fallback = board.slug.split(/[-_]+/).filter(Boolean).map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");
  try {
    let name: string | undefined;
    if (board.provider === "greenhouse") {
      const document = await read(`https://boards-api.greenhouse.io/v1/boards/${board.slug}`, { contentTypes: /^application\/json\b/, allowHost });
      const value = (JSON.parse(document.text) as { name?: unknown } | null)?.name;
      name = typeof value === "string" ? value : undefined;
    } else {
      const document = await read(boardPage(board), { allowHost });
      name = /<title>([^<]{1,200})<\/title>/i.exec(document.text)?.[1];
    }
    return htmlToText(name ?? "").replace(/\s+/g, " ").slice(0, 120).trim() || fallback;
  } catch {
    return fallback;
  }
}
