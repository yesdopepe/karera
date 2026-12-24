import type { SafeFetch } from "../security/safe-fetch";

/** One opening on a public Greenhouse or Lever board. */
export type Posting = {
  provider: "greenhouse" | "lever";
  region: "global" | "eu";
  board: string;
  id: string;
};
export type PostingDetails = { title: string; company: string; location: string | null; url: string; description: string | null };

const boardToken = /^[a-z0-9](?:[a-z0-9_-]{0,78}[a-z0-9])?$/i;
const greenhouseId = /^[1-9]\d{0,19}$/;
const leverId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function posting(provider: Posting["provider"], region: Posting["region"], board: string | null | undefined, id: string | null | undefined): Posting | null {
  if (!board || !id || !boardToken.test(board)) return null;
  if (!(provider === "greenhouse" ? greenhouseId : leverId).test(id)) return null;
  // Lever board names are case-sensitive (jobs.lever.co/AIFund exists, /aifund does not). Greenhouse ones are not.
  return { provider, region, board: provider === "lever" ? board : board.toLowerCase(), id: id.toLowerCase() };
}

/** Reads a pasted link. Only the board and posting ids are kept, never the URL. */
export function parsePostingUrl(value: string): Posting | null {
  const text = value.trim();
  if (text.length > 2_048) return null;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const [first, second, third] = url.pathname.split("/").filter(Boolean);
  if (host === "job-boards.greenhouse.io" || host === "boards.greenhouse.io") {
    if (first === "embed") {
      return posting("greenhouse", "global", url.searchParams.get("for"), url.searchParams.get("token"));
    }
    return second === "jobs" ? posting("greenhouse", "global", first, third) : null;
  }
  if (host === "jobs.lever.co") return posting("lever", "global", first, second);
  if (host === "jobs.eu.lever.co") return posting("lever", "eu", first, second);
  return null;
}

/** The posting behind a saved job row. */
export function postingFromJob(job: { source: string; sourceJobId: string; canonicalUrl: string }): Posting | null {
  const split = job.sourceJobId.lastIndexOf(":");
  const board = job.sourceJobId.slice(0, split);
  const id = job.sourceJobId.slice(split + 1);
  if (split < 1) return null;
  if (job.source === "greenhouse") return posting("greenhouse", "global", board, id);
  if (job.source !== "lever") return null;
  return posting("lever", /^https:\/\/jobs\.eu\.lever\.co\//.test(job.canonicalUrl) ? "eu" : "global", board, id);
}

export const sourceJobId = ({ board, id }: Posting) => `${board}:${id}`;

/** The page a person reads, and the page that holds the form. */
export function postingUrls({ provider, region, board, id }: Posting) {
  if (provider === "greenhouse") {
    const url = `https://job-boards.greenhouse.io/${board}/jobs/${id}`;
    return { posting: url, form: url };
  }
  const url = `https://${region === "eu" ? "jobs.eu" : "jobs"}.lever.co/${board}/${id}`;
  return { posting: url, form: url + "/apply" };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};

function line(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, max).trimEnd() || null;
}

const entities: Record<string, string> = { lt: "<", gt: ">", quot: "\"", apos: "'", amp: "&", nbsp: " " };
function plainText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const decode = (text: string) => text.replace(/&(lt|gt|quot|apos|amp|nbsp|#39);/g, (match, name: string) => name === "#39" ? "'" : entities[name] ?? match);
  // Greenhouse sends its HTML entity-encoded, so decode before and after removing tags.
  return line(decode(decode(value.slice(0, 200_000)).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")), max);
}

const titleCase = (board: string) => board.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Reads the public job API. Throws SafeFetchError when the posting is gone or unreachable. */
export async function readPosting(target: Posting, fetchDocument: SafeFetch): Promise<PostingDetails | null> {
  const { provider, region, board, id } = target;
  const api = provider === "greenhouse"
    ? `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}`
    : `https://${region === "eu" ? "api.eu" : "api"}.lever.co/v0/postings/${board}/${id}?mode=json`;
  const host = new URL(api).hostname;
  const document = await fetchDocument(api, { allowHost: (value) => value === host, contentTypes: /^application\/json\b/ });
  let row: Record<string, unknown>;
  try { row = record(JSON.parse(document.text)); } catch { return null; }
  const title = line(provider === "greenhouse" ? row.title : row.text, 200);
  if (!title) return null;
  return {
    title,
    company: (provider === "greenhouse" ? line(row.company_name, 120) : null) ?? titleCase(board),
    location: line(record(provider === "greenhouse" ? row.location : row.categories)[provider === "greenhouse" ? "name" : "location"], 250),
    url: postingUrls(target).posting,
    description: plainText(provider === "greenhouse" ? row.content : row.descriptionPlain, 8_000),
  };
}
