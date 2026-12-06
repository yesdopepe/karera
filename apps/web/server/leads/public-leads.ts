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
  {
    company: "Midas",
    provider: "Lever",
    slug: "getmidas",
    url: "https://jobs.lever.co/getmidas",
    endpoint: "https://api.lever.co/v0/postings/getmidas?mode=json&limit=501",
  },
  {
    company: "Commencis",
    provider: "Lever",
    slug: "commencis",
    url: "https://jobs.lever.co/commencis",
    endpoint: "https://api.lever.co/v0/postings/commencis?mode=json&limit=501",
  },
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
  if (typeof value !== "string" || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const path = url.pathname.replace(/\/$/, "");
    if (board.provider === "Greenhouse") {
      if (!["job-boards.greenhouse.io", "boards.greenhouse.io"].includes(url.hostname)) return null;
      if (path !== `/${board.slug}/jobs/${id}`) return null;
    } else {
      if (!["jobs.lever.co", "jobs.eu.lever.co"].includes(url.hostname)) return null;
      if (path !== `/${board.slug}/${id}`) return null;
    }
    // Drop tracking and fragments. Never hand off an apply URL or redirect.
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
    : typeof row.id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id) ? row.id : null;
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

async function readLimitedJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body || !/application\/json\b/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error("Unexpected job board response");
  }
  if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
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
      if (bytes > MAX_RESPONSE_BYTES) throw new Error("Job board response too large");
      result += decoder.decode(value, { stream: true });
    }
    completed = true;
    return JSON.parse(result + decoder.decode()) as unknown;
  } finally {
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchBoard(board: Board, fetcher: typeof fetch): Promise<PublicLead[]> {
  const body = await readLimitedJson(await fetcher(board.endpoint, {
    method: "GET",
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    next: { revalidate: 300 },
  }));
  const rows = board.provider === "Greenhouse" ? record(body)?.jobs : body;
  if (!Array.isArray(rows) || rows.length > MAX_LISTINGS) throw new Error("Unexpected job board data");
  const metadata = record(record(body)?.meta);
  if (typeof metadata?.total === "number" && metadata.total > rows.length) throw new Error("Incomplete job board data");
  const jobs = rows.map((row) => normalize(row, board)).filter((job): job is PublicLead => job !== null);
  if (rows.length && !jobs.length) throw new Error("No usable job board rows");
  return [...new Map(jobs.map((job) => [job.id, job])).values()];
}

function tokens(text: string) {
  return (text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [])
    .map((token) => token === "turkiye" ? "turkey" : token);
}

function matches(text: string, query: string) {
  const words = tokens(text);
  return tokens(query.slice(0, 100)).every((term) => words.some((word) =>
    word === term || (term.length >= 4 && word.startsWith(term)),
  ));
}

// Keep the browser's search terms on our server. Provider requests go only to
// the fixed public endpoints above and never contain candidate data.
export function makePublicLeadFinder(fetcher: typeof fetch) {
  return async (query: Query) => {
    const checkedAt = new Date().toISOString();
    const boardsChecked = await Promise.all(boards.map(async (board) => {
      const source = { company: board.company, provider: board.provider, url: board.url };
      try {
        const jobs = await fetchBoard(board, fetcher);
        return { jobs, source: { ...source, status: "ok" as const } };
      } catch {
        return { jobs: [], source: { ...source, status: "unavailable" as const } };
      }
    }));
    const matchesByBoard = boardsChecked.map(({ jobs }) => jobs.filter((job) =>
      matches(`${job.title} ${job.company}`, query.keyword) && matches(job.location ?? "", query.location),
    ));
    // Interleave boards so a long list from one company does not hide the other.
    const jobs: PublicLead[] = [];
    for (let index = 0; jobs.length < MAX_RESULTS && matchesByBoard.some((matches) => index < matches.length); index++) {
      for (const matches of matchesByBoard) {
        if (matches[index] && jobs.length < MAX_RESULTS) jobs.push(matches[index]);
      }
    }
    return { jobs, sources: boardsChecked.map(({ source }) => source), checkedAt };
  };
}

export async function findPublicLeads(query: Query) {
  return makePublicLeadFinder(fetch)(query);
}
