import { isIP } from "node:net";

import { checkPublicUrl } from "../security/safe-fetch";
import type { PageLink } from "./page-text";
import { foldWords } from "./text";

export const pageKinds = ["home", "about", "product", "careers", "contact", "docs", "blog"] as const;
export type PageKind = (typeof pageKinds)[number];

const under = (host: string, base: string) => host === base || host.endsWith("." + base);
/** Hosts shared by many companies: a page there does not speak for the whole site. */
const socialHosts = ["linkedin.com", "facebook.com", "instagram.com", "x.com", "twitter.com", "youtube.com", "medium.com",
  "github.com", "gitlab.io", "wikipedia.org", "crunchbase.com", "glassdoor.com", "indeed.com", "kariyer.net", "google.com"];
const jobBoardHosts = ["greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "smartrecruiters.com", "teamtailor.com",
  "personio.com", "personio.de", "recruitee.com", "bamboohr.com", "breezy.hr", "myworkdayjobs.com", "icims.com", "jobvite.com", "rippling.com", "peoplise.com"];

export type CompanySite = { host: string; url: string };
export type SiteProblem = "invalid" | "shared" | "job_board";

/** Turns what a person typed into the company's own host, without "www.". */
export function companySite(input: string): CompanySite | SiteProblem {
  const value = input.trim();
  if (!value || value.length > 2_000 || /[\s@\\]/.test(value)) return "invalid";
  const withScheme = /^https?:\/\//i.test(value) ? value.replace(/^http:/i, "https:") : "https://" + value;
  let url: URL;
  try { url = checkPublicUrl(withScheme); } catch { return "invalid"; }
  const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!host.includes(".") || isIP(host.replace(/^\[|\]$/g, ""))) return "invalid";
  if (jobBoardHosts.some((base) => under(host, base))) return "job_board";
  // The company behind a shared site can still be researched by its home page.
  if (socialHosts.some((base) => under(host, base)) && url.pathname !== "/") return "shared";
  return { host, url: url.origin + "/" };
}

export const onCompanyHost = (base: string) => (host: string) => under(host.toLowerCase().replace(/\.$/, ""), base);

const kindPatterns: [Exclude<PageKind, "home">, RegExp][] = [
  ["careers", /careers?|jobs?\b|join-us|join us|work-with-us|work with us|working-at|kariyer|open-positions|open positions|vacanc|is-ilan|bize-katil/],
  ["contact", /contact|iletisim|bize-ulas|get-in-touch/],
  ["docs", /\bdocs?\b|documentation|developers?\b|api-reference|dokuman/],
  ["blog", /\bblog\b|engineering|newsroom|\bnews\b|haberler/],
  ["about", /\babout\b|about-us|hakkimizda|hakkinda|kurumsal|biz-kimiz|who-we-are|our-story|mission|\bcompany\b|\bteam\b|\bculture\b/],
  ["product", /\bproducts?\b|platform|solutions?|features?|services?\b|how-it-works|urunler|\burun\b|cozumler|hizmetler/],
];
const unusable = /\.(?:pdf|zip|png|jpe?g|gif|svg|webp|mp4|xml|rss|ics|dmg|exe|docx?|xlsx?|pptx?)$|\/(?:log-?in|sign-?in|sign-?up|register|giris|cart|checkout|cdn-cgi|search|tags?|author|(?:privacy|gizlilik|terms|legal|cookie|kvkk)[^/]*)(?:\/|$)/;
const unusableHost = /^(?:status|login|auth|accounts?|app|dashboard|console|cdn|static|assets)\./;

export function pageKind(url: string, text = ""): Exclude<PageKind, "home"> | null {
  const { hostname, pathname } = new URL(url);
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { /* Keep the encoded path. */ }
  // An article about a career fair is news, not a place to apply.
  if (/^(?:blog|news|newsroom|press)\./.test(hostname) || /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:blog|news|newsroom|press|haberler)\//.test(path.toLowerCase())) return "blog";
  const target = foldWords(hostname.split(".").slice(0, -2).join(" ") + " " + path);
  // The address says more than the label: "Join our product team" is careers.
  return kindPatterns.find(([, pattern]) => pattern.test(target))?.[0]
    ?? kindPatterns.find(([, pattern]) => pattern.test(foldWords(text)))?.[0] ?? null;
}

export type PlannedPage = { url: string; kind: PageKind; guessed: boolean };

/**
 * Chooses a few pages that describe the company, best first. Common addresses
 * are only tried when the home page does not link to that kind of page.
 */
export function planPages(home: string, links: PageLink[], host: string, limit: number): PlannedPage[] {
  const allowed = onCompanyHost(host);
  const homeLanguage = /^\/([a-z]{2})(?:[-_][a-z]{2})?(?:\/|$)/i.exec(new URL(home).pathname)?.[1]?.toLowerCase();
  const byKind = new Map<PageKind, { url: string; score: number }[]>();
  const seen = new Set([pageKey(home)]);
  for (const link of links) {
    let url: URL;
    try { url = checkPublicUrl(link.url); } catch { continue; }
    if (!allowed(url.hostname) || unusableHost.test(url.hostname) || unusable.test(url.pathname.toLowerCase())) continue;
    url.search = "";
    const key = pageKey(url.href);
    if (seen.has(key)) continue;
    const kind = pageKind(url.href, link.text);
    if (!kind) continue;
    seen.add(key);
    const depth = url.pathname.split("/").filter(Boolean).length;
    const language = /^\/([a-z]{2})(?:[-_][a-z]{2})?(?:\/|$)/i.exec(url.pathname)?.[1]?.toLowerCase();
    // Prefer overview pages in the language of the home page.
    const score = depth + (pageKind(url.href) === kind ? 0 : 2) + (language && language !== homeLanguage ? 4 : 0);
    byKind.set(kind, [...byKind.get(kind) ?? [], { url: url.href, score }]);
  }
  for (const candidates of byKind.values()) candidates.sort((a, b) => a.score - b.score);

  const order = ["about", "careers", "product", "contact", "docs", "blog"] as const;
  const guesses: Partial<Record<PageKind, string>> = { about: "/about", careers: "/careers", contact: "/contact" };
  const planned: PlannedPage[] = [];
  for (const kind of order) {
    const best = byKind.get(kind)?.shift();
    const guess = guesses[kind];
    if (best) planned.push({ url: best.url, kind, guessed: false });
    else if (guess) planned.push({ url: new URL(guess, home).href, kind, guessed: true });
  }
  for (const kind of ["product", "about", "blog", "product"] as const) {
    const next = byKind.get(kind)?.shift();
    if (next) planned.push({ url: next.url, kind, guessed: false });
  }
  return planned.slice(0, limit);
}

export function pageKey(value: string) {
  const url = new URL(value);
  return url.hostname.replace(/^www\./, "") + (url.pathname.replace(/\/+$/, "") || "/");
}

const careersPlace = /^(?:careers?|jobs?|kariyer|open-positions|join-us|work-with-us|vacancies|is-ilanlari|working-at-.*)$/;
function isCareersHome({ hostname, pathname }: URL) {
  return careersPlace.test(hostname.split(".")[0]!) || pathname.toLowerCase().split("/").some((part) => careersPlace.test(part));
}

/** A careers page or hiring board linked from the company's own pages. Browse only. */
export type Channel = { label: string; url: string; foundOn: string };

export function careersChannels(pages: { url: string; kind: PageKind; links: PageLink[] }[], host: string): Channel[] {
  const allowed = onCompanyHost(host);
  const found = new Map<string, Channel>();
  for (const page of pages) {
    if (page.kind === "careers") found.set(pageKey(page.url), { label: "Careers page", url: page.url, foundOn: page.url });
  }
  for (const page of pages) {
    for (const link of page.links) {
      let url: URL;
      try { url = checkPublicUrl(link.url); } catch { continue; }
      const board = jobBoardHosts.some((base) => under(url.hostname, base));
      if (!board && !(allowed(url.hostname) && !unusable.test(url.pathname.toLowerCase()) && isCareersHome(url) && pageKind(url.href) !== "blog")) continue;
      // One entry per board, not one per opening.
      const first = url.pathname.split("/").filter(Boolean)[0];
      const target = board ? url.origin + (first ? "/" + first : "/") : url.origin + url.pathname;
      const key = pageKey(target);
      if (!found.has(key)) found.set(key, { label: board ? "Hiring board" : "Careers page", url: target, foundOn: page.url });
    }
  }
  const depth = (channel: Channel) => new URL(channel.url).pathname.split("/").filter(Boolean).length;
  // The same page in another language, or the same board on another host name.
  const place = (channel: Channel) => {
    const { hostname, pathname } = new URL(channel.url);
    const board = jobBoardHosts.find((base) => under(hostname, base));
    return board ? board + pathname : pageKey(channel.url).replace(/\/[a-z]{2}(?:[-_][a-z]{2})?(?=\/)/i, "");
  };
  const places = new Set<string>();
  const kept: Channel[] = [];
  for (const channel of [...found.values()].sort((a, b) => depth(a) - depth(b))) {
    if (places.has(place(channel))) continue;
    // A single opening adds nothing once its overview page is listed.
    if (kept.some((parent) => pageKey(channel.url).startsWith(pageKey(parent.url) + "/"))) continue;
    places.add(place(channel));
    kept.push(channel);
  }
  return kept.slice(0, 3);
}
