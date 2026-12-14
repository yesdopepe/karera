import { isLeverBoard, isLeverPostingId, leverBoards, leverPostingUrl } from "./lever-boards";

// Authentication is not required for these public, read-only job endpoints:
// https://docs.greenhouse.io/job-board.html#authentication
// https://github.com/lever/postings-api#list
type Provider = "Greenhouse" | "Lever";
type Query = { keyword: string; location: string };

export type PublicLead = {
  id: string;
  company: string;
  title: string;
  location: string | null;
  url: string;
  provider: Provider;
};

type Board = {
  company: string;
  provider: Provider;
  slug: string;
  url: string;
  endpoint: string;
};

const boards: readonly Board[] = [
  {
    company: "GitLab",
    provider: "Greenhouse",
    slug: "gitlab",
    url: "https://job-boards.greenhouse.io/gitlab",
    endpoint: "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs",
  },
  ...Object.entries(leverBoards).map(([slug, entry]) => ({
    company: entry.company,
    provider: "Lever" as const,
    slug,
    url: `https://${entry.postingHost}/${slug}`,
    endpoint: `https://${entry.apiHost}/v0/postings/${slug}?mode=json&limit=501`,
  })),
];

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_LISTINGS = 500;
const MAX_RESULTS = 30;
const TIMEOUT_MS = 5_000;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim().replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  return result ? result.slice(0, max) : null;
}

function postingUrl(value: unknown, board: Board, id: string) {
  if (board.provider === "Lever") return isLeverBoard(board.slug) ? leverPostingUrl(value, board.slug, id) : null;
  if (typeof value !== "string" || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/\/$/, "");
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["job-boards.greenhouse.io", "boards.greenhouse.io"].includes(url.hostname) ||
        path !== `/${board.slug}/jobs/${id}`) return null;
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}

function normalize(value: unknown, board: Board): PublicLead | null {
  const row = record(value);
  if (!row) return null;
  const greenhouse = board.provider === "Greenhouse";
  const id = greenhouse
    ? typeof row.id === "number" && Number.isSafeInteger(row.id) && row.id > 0 ? String(row.id) : null
    : typeof row.id === "string" && isLeverPostingId(row.id) ? row.id : null;
  if (!id) return null;
  const title = clean(greenhouse ? row.title : row.text, 200);
  const url = postingUrl(greenhouse ? row.absolute_url : row.hostedUrl, board, id);
  if (!title || !url) return null;

  const categories = record(row.categories);
  const locations = Array.isArray(categories?.allLocations)
    ? categories.allLocations.slice(0, 20).map((location) => clean(location, 100)).filter(Boolean)
    : [];
  const location = greenhouse ? clean(record(row.location)?.name, 250)
    : clean([...new Set([clean(categories?.location, 100), ...locations].filter(Boolean))].join("; "), 250);
  return { id: `${board.provider.toLowerCase()}:${board.slug}:${id}`, company: board.company,
    title, location, url, provider: board.provider };
}

async function readLimitedJson(response: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<unknown> {
  if (response.redirected || !response.ok || !response.body || !/application\/json\b/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Unexpected job board response");
  }
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body.cancel();
    throw new Error("Job board response too large");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let result = "";
  let completed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("Job board response too large");
      result += decoder.decode(value, { stream: true });
    }
    completed = true;
    return JSON.parse(result + decoder.decode()) as unknown;
  } finally {
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchBoardRows(board: Board, fetcher: typeof fetch, archive: boolean) {
  const endpoint = archive && board.provider === "Greenhouse" ? board.endpoint + "?content=true" : board.endpoint;
  const body = await readLimitedJson(await fetcher(endpoint, {
    method: "GET",
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(archive ? 15_000 : TIMEOUT_MS),
    ...(archive ? { cache: "no-store" } : { next: { revalidate: 300 } }),
  }), archive ? 5 * 1024 * 1024 : MAX_RESPONSE_BYTES);
  const rows = board.provider === "Greenhouse" ? record(body)?.jobs : body;
  if (!Array.isArray(rows) || rows.length > MAX_LISTINGS) throw new Error("Unexpected job board data");
  const metadata = record(record(body)?.meta);
  if (typeof metadata?.total === "number" && metadata.total > rows.length) throw new Error("Incomplete job board data");
  const accepted = new Map<string, { lead: PublicLead; row: Record<string, unknown> }>();
  const duplicateIds = new Set<string>();
  let rejectedRows = 0;
  for (const row of rows) {
    const raw = record(row);
    const lead = raw && normalize(raw, board);
    if (!lead) { rejectedRows++; continue; }
    if (duplicateIds.has(lead.id)) { rejectedRows++; continue; }
    if (archive && accepted.delete(lead.id)) {
      duplicateIds.add(lead.id);
      rejectedRows += 2;
      continue;
    }
    accepted.set(lead.id, { lead, row: raw });
  }
  if (rows.length && !accepted.size) throw new Error("No usable job board rows");
  return { endpoint, jobs: [...accepted.values()], rejectedRows };
}

// Only the bounded, fixed public job feeds are supported. For archives, skip
// ambiguous duplicate identities rather than trusting provider ordering.
export async function readPublicBoardsForIngest(fetcher: typeof fetch) {
  return Promise.all(boards.map(async (board) => {
    const source = { slug: board.slug, provider: board.provider, company: board.company };
    try {
      return { source, status: "ok" as const, ...await fetchBoardRows(board, fetcher, true) };
    } catch {
      return { source, status: "unavailable" as const };
    }
  }));
}

function tokens(text: string) {
  return (text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [])
    .map((token) => token === "turkiye" ? "turkey" : token);
}

const noExactTerms: ReadonlySet<string> = new Set();
const exactDomainTerms: ReadonlySet<string> = new Set(["data"]);

function matches(text: string, query: string, exactTerms: ReadonlySet<string> = noExactTerms) {
  const words = tokens(text);
  return tokens(query.slice(0, 100)).every((term) => words.some((word) =>
    word === term || (!exactTerms.has(term) && term.length >= 4 && word.startsWith(term)),
  ));
}

function keywordRank(lead: PublicLead, keyword: string) {
  const role = tokens(keyword.slice(0, 100)).join(" ");
  if (!/^(?:data engineer(?:s|ing)?|veri muhendis(?:i|ligi))$/u.test(role)) {
    // A domain word isn't a stem: "data" must not turn into "database".
    return matches(lead.title + " " + lead.company, keyword, exactDomainTerms) ? 1 : 0;
  }

  // For this supported role, use explicit titles and close title aliases only.
  // A database-oriented engineering title or a management opening isn't a
  // substitute. An empty result is preferable to silently widening the role.
  const title = tokens(lead.title).join(" ");
  if (/\b(?:director|manager|head|chief|vp|vice president)\b/u.test(title)) return 0;
  if (/\b(?:data engineer(?:s|ing)?|veri muhendis(?:i|ligi))\b/u.test(title)) return 2;
  const alias = /\b(?:data (?:platform|infrastructure|integration|pipelines?)|etl|elt|analytics) (?:software )?engineer(?:s|ing)?\b/u.test(title)
    || /\b(?:software|backend) engineers? (?:data (?:platform|infrastructure|pipelines?)|etl)\b/u.test(title);
  return alias ? 1 : 0;
}

// Lever exposes workplaceType separately from the city, but does not support
// filtering by it on the board API. Keep the employer's display text intact.
function matchesLocation(lead: PublicLead, rawWorkplaceType: unknown, query: string) {
  const place = lead.location ?? "";
  // The frozen Midas feed spells the on-site enum without a hyphen.
  const workplaceType = rawWorkplaceType === "onsite" ? "on-site" : rawWorkplaceType;
  if (lead.provider !== "Lever" || (workplaceType !== "remote" && workplaceType !== "hybrid" && workplaceType !== "on-site")) {
    return matches(place, query);
  }
  const normalized = query.slice(0, 100).toLowerCase().replace(/\bon[- ]?site\b/g, "on-site");
  const mode = /\b(?:remote|hybrid|on-site)\b/g;
  const requested = normalized.match(mode) ?? [];
  return requested.every((term) => term === workplaceType) && matches(place, normalized.replace(mode, " "));
}

// Keep the browser's search terms on our server. Provider requests go only to
// the fixed public endpoints above and never contain candidate data.
export function makePublicLeadFinder(fetcher: typeof fetch) {
  return async (query: Query) => {
    const checkedAt = new Date().toISOString();
    const boardsChecked = await Promise.all(boards.map(async (board) => {
      const source = { company: board.company, provider: board.provider, url: board.url };
      try {
        const rows = await fetchBoardRows(board, fetcher, false);
        const jobs = rows.jobs.flatMap(({ lead, row }) => {
          const rank = keywordRank(lead, query.keyword);
          return rank && matchesLocation(lead, row.workplaceType, query.location) ? [{ lead, rank }] : [];
        });
        return { jobs, source: { ...source, status: "ok" as const } };
      } catch {
        return { jobs: [], source: { ...source, status: "unavailable" as const } };
      }
    }));
    // Prefer direct titles to aliases while interleaving boards within each
    // tier so a long list from one company does not hide another source.
    const jobs: PublicLead[] = [];
    for (const rank of [2, 1]) {
      const matchesByBoard = boardsChecked.map((board) => board.jobs.filter((job) => job.rank === rank));
      for (let index = 0; jobs.length < MAX_RESULTS && matchesByBoard.some((matches) => index < matches.length); index++) {
        for (const matches of matchesByBoard) {
          if (matches[index] && jobs.length < MAX_RESULTS) jobs.push(matches[index].lead);
        }
      }
    }
    return { jobs, sources: boardsChecked.map(({ source }) => source), checkedAt };
  };
}

export async function findPublicLeads(query: Query) {
  return makePublicLeadFinder(fetch)(query);
}

export type LeverPostingResult =
  | { status: "ready"; posting: PublicLead }
  | { status: "not_found" | "unavailable" };

// The public Lever API provides posting metadata, not custom questions or an
// authoritative required-field list. Never request the application endpoint,
// credentials, profile facts, or URLs supplied by a browser or the provider.
export function makeLeverPostingReader(fetcher: typeof fetch) {
  return async (boardName: string, postingId: string): Promise<LeverPostingResult> => {
    if (!isLeverBoard(boardName) || !isLeverPostingId(postingId)) return { status: "not_found" };
    const board = boards.find(({ provider, slug }) => provider === "Lever" && slug === boardName);
    if (!board) return { status: "not_found" };
    try {
      const response = await fetcher(`https://${leverBoards[boardName].apiHost}/v0/postings/${boardName}/${postingId}?mode=json`, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (response.redirected || !response.ok) {
        await response.body?.cancel().catch(() => {});
        return { status: !response.redirected && [404, 410].includes(response.status) ? "not_found" : "unavailable" };
      }
      const body = await readLimitedJson(response);
      if (record(body)?.id !== postingId) return { status: "unavailable" };
      const posting = normalize(body, board);
      return posting ? { status: "ready", posting } : { status: "unavailable" };
    } catch {
      return { status: "unavailable" };
    }
  };
}

export async function getLeverPosting(board: string, postingId: string): Promise<LeverPostingResult> {
  return makeLeverPostingReader(fetch)(board, postingId);
}
