import { SafeFetchError, type SafeFetch } from "../security/safe-fetch";
import { chunkBlocks, readPageText, type PageText } from "./page-text";
import { readRobots, robotsAllow } from "./robots";
import { onCompanyHost, pageKey, planPages, type CompanySite, type PageKind } from "./site";

export type SitePage = {
  url: string; kind: PageKind; title: string; fetchedAt: string; responseSha256: string;
  text: PageText; chunks: string[];
};
export type SiteReadError = "blocked_by_site" | "moved" | "unreachable" | "no_text";
export type SiteRead = { ok: true; pages: SitePage[]; skipped: number } | { ok: false; error: SiteReadError };

const pageLimit = 8;
const attemptLimit = 12;
const htmlOnly = /^(?:text\/html|application\/xhtml\+xml)\b/;

/**
 * Reads a few public pages of one company, one at a time. Every request,
 * including each redirect, must stay on the company's own domain.
 */
export async function readCompanySite(site: CompanySite, options: {
  fetcher: SafeFetch;
  onPage?: (page: SitePage) => Promise<void>;
  signal?: AbortSignal;
  pauseMs?: number;
  budgetMs?: number;
}): Promise<SiteRead> {
  const { fetcher, onPage, signal, pauseMs = 700, budgetMs = 100_000 } = options;
  const allowHost = onCompanyHost(site.host);
  const deadline = Date.now() + budgetMs;
  const robotsByOrigin = new Map<string, Awaited<ReturnType<typeof readRobots>>>();
  const pages: SitePage[] = [];
  const seen = new Set<string>();
  // Menus and banners repeat on every page; keep each paragraph once.
  const seenBlocks = new Set<string>();
  let skipped = 0;
  let pause = pauseMs;

  async function rulesFor(url: string) {
    const { origin } = new URL(url);
    if (!robotsByOrigin.has(origin)) {
      const rules = await readRobots(origin, fetcher, allowHost);
      robotsByOrigin.set(origin, rules);
      pause = Math.max(pause, rules?.delayMs ?? 0);
    }
    return robotsByOrigin.get(origin) ?? null;
  }

  async function read(url: string, kind: PageKind): Promise<SitePage | null> {
    const rules = await rulesFor(url);
    if (!rules || !robotsAllow(rules, url)) { skipped += 1; return null; }
    const document = await fetcher(url, { allowHost, contentTypes: htmlOnly, maxBytes: 4_000_000, timeoutMs: 15_000 });
    const key = pageKey(document.url);
    if (seen.has(key)) return null;
    // A redirect may lead to an address the site asked robots not to read.
    const finalRules = await rulesFor(document.url);
    if (!finalRules || !robotsAllow(finalRules, document.url)) { skipped += 1; return null; }
    seen.add(key);
    const text = readPageText(document.text, document.url);
    const page: SitePage = {
      url: document.url, kind, title: text.title ?? new URL(document.url).hostname, fetchedAt: document.fetchedAt,
      responseSha256: document.sha256, text,
      chunks: chunkBlocks(text.blocks.filter((block) => !seenBlocks.has(block) && Boolean(seenBlocks.add(block)))),
    };
    if (page.chunks.length) {
      pages.push(page);
      await onPage?.(page);
    }
    return page;
  }

  let home: SitePage | null;
  try {
    home = await read(site.url, "home").catch(async (error: unknown) => {
      // Many companies only answer on "www".
      if (error instanceof SafeFetchError && ["dns_failed", "network_error", "timeout"].includes(error.code) && !new URL(site.url).hostname.startsWith("www.")) {
        return read(site.url.replace("https://", "https://www."), "home");
      }
      throw error;
    });
  } catch (error) {
    if (!(error instanceof SafeFetchError)) throw error;
    if (error.code === "blocked_url") return { ok: false, error: "moved" };
    if (error.code === "http_error" && [401, 403, 429].includes(error.status ?? 0)) return { ok: false, error: "blocked_by_site" };
    return { ok: false, error: "unreachable" };
  }
  if (!home) return { ok: false, error: "blocked_by_site" };

  let attempts = 0;
  for (const planned of planPages(home.url, home.text.links, site.host, attemptLimit)) {
    if (pages.length >= pageLimit || attempts >= attemptLimit || Date.now() + pause > deadline || signal?.aborted) break;
    if (seen.has(pageKey(planned.url))) continue;
    attempts += 1;
    await new Promise((resolve) => setTimeout(resolve, pause));
    try {
      await read(planned.url, planned.kind);
    } catch (error) {
      if (!(error instanceof SafeFetchError)) throw error;
      if (!planned.guessed) skipped += 1;
    }
  }
  return pages.length ? { ok: true, pages, skipped } : { ok: false, error: "no_text" };
}
