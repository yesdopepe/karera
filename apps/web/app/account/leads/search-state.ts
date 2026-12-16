import { isLeverBoard, leverPostingUrl } from "../../../server/leads/lever-boards";

export const MAX_SEARCH_LENGTH = 100;
export const MAX_DISPLAY_JOBS = 30;

type Params = Record<string, string | string[] | undefined>;

function searchField(value: Params[string]): string {
  return typeof value === "string"
    ? value.slice(0, MAX_SEARCH_LENGTH).trim()
    : "";
}

export function parseLeadSearch(params: Params) {
  return {
    submitted: params.search === "1",
    keyword: searchField(params.keyword),
    location: searchField(params.location),
  };
}

export function shouldPrefillLeadSearch(params: Params) {
  return params.prefill === "1" && params.search === undefined &&
    params.keyword === undefined && params.location === undefined;
}

export function sourceStatus(sources: ReadonlyArray<{ status: "ok" | "unavailable" }>) {
  const available = sources.filter((source) => source.status === "ok").length;
  if (!available) return "unavailable";
  return available < sources.length ? "partial" : "complete";
}

const PUBLIC_BOARD_HOSTS = new Set([
  "job-boards.greenhouse.io",
  "boards.greenhouse.io",
  "jobs.lever.co",
  "jobs.eu.lever.co",
]);

export function officialBoardHref(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" || url.username || url.password || url.port ||
      !PUBLIC_BOARD_HOSTS.has(url.hostname)
    ) return null;
    return value;
  } catch {
    return null;
  }
}

// Only offer the live application preview for the Greenhouse board we support.
export function applicationPreviewHref(job: { id: string; provider: string; url: string }) {
  if (job.provider !== "Greenhouse") return null;
  const match = /^greenhouse:gitlab:([1-9][0-9]{0,17})$/.exec(job.id);
  const href = officialBoardHref(job.url);
  if (!match || match[0] !== job.id || !href) return null;
  const source = new URL(href);
  if (!["job-boards.greenhouse.io", "boards.greenhouse.io"].includes(source.hostname) ||
      source.pathname !== `/gitlab/jobs/${match[1]}`) return null;
  return `/account/application-preview/greenhouse/${match[1]}`;
}

// Lever hosted forms use a separate review route and metadata adapter.
export function leverApplicationPreviewHref(job: { id: string; provider: string; url: string }) {
  if (job.provider !== "Lever") return null;
  const [provider, board, id, ...extra] = job.id.split(":");
  if (provider !== "lever" || !board || !id || extra.length || !isLeverBoard(board) || !leverPostingUrl(job.url, board, id)) return null;
  return `/account/application-preview/lever/${board}/${id}`;
}

export function workspaceApplicationReviewHref(
  job: { id: string; provider: string; url: string },
  filters: { keyword: string; location: string },
) {
  // Reuse the standalone route's trusted board and posting checks before
  // constructing the internal workspace URL. Never forward the source URL.
  const path = applicationPreviewHref(job) ?? leverApplicationPreviewHref(job);
  if (!path) return null;
  const [, , , provider, postingOrBoard, leverPosting] = path.split("/");
  const params = new URLSearchParams({ review: "application" });
  if (provider === "lever") {
    params.set("board", postingOrBoard);
    params.set("job", leverPosting);
  } else {
    params.set("job", postingOrBoard);
  }
  params.set("search", "1");
  const keyword = searchField(filters.keyword);
  const location = searchField(filters.location);
  if (keyword) params.set("keyword", keyword);
  if (location) params.set("location", location);
  // Inline review focuses its own heading. Its full-review pane is hidden
  // initially, so do not target that pane's fragment for Greenhouse.
  if (provider === "greenhouse") {
    params.set("inline", "1");
    return `/account/assistant?${params}`;
  }
  return `/account/assistant?${params}#career-review`;
}
