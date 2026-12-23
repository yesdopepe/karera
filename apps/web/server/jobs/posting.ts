import { createHash } from "node:crypto";

import type { BoardRef } from "./boards";
import { htmlToText, tidyText } from "./html-text";

export const captureVersion = "karera-job-v2";
export const maxDescription = 24_000;

export type JobContent = {
  company: string;
  title: string;
  location: string | null;
  department: string | null;
  team: string | null;
  commitment: string | null;
  workplaceType: string | null;
  description: string | null;
};

export type JobPosting = {
  /** The board name and the provider's own id. Unique within a provider. */
  sourceJobId: string;
  url: string;
  postedAt: string | null;
  contentHash: string;
  content: JobContent;
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};

function line(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, max).trimEnd();
  return text || null;
}

const uniqueLine = (values: unknown[], max: number) =>
  line([...new Set(values.map((value) => line(value, 120)).filter((value) => value !== null))].join("; "), max);

function isoDate(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const date = new Date(value);
  const year = date.getUTCFullYear();
  return Number.isFinite(date.getTime()) && year >= 2000 && year < 2100 ? date.toISOString() : null;
}

/** Employer links often point to their own site. Keep https and the job id only. */
function employerUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2_048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || !url.hostname.includes(".")) return null;
  url.protocol = "https:";
  url.hash = "";
  const jobId = url.searchParams.get("gh_jid");
  url.search = jobId && /^\d{1,20}$/.test(jobId) ? "?gh_jid=" + jobId : "";
  return url.href;
}

function greenhouseContent(row: Record<string, unknown>, company: string): JobContent | null {
  const title = line(row.title, 200);
  if (!title) return null;
  const names = (value: unknown) => Array.isArray(value) ? value.slice(0, 20).map((item) => record(item).name) : [];
  // The fragment arrives entity-encoded: decode it once, then read it as HTML.
  const raw = typeof row.content === "string" ? row.content.slice(0, 200_000) : "";
  const html = raw.trimStart().startsWith("&lt;") ? decodeEntities(raw) : raw;
  return {
    company, title, location: line(record(row.location).name, 250),
    department: uniqueLine(names(row.departments), 250), team: null, commitment: null, workplaceType: null,
    description: htmlToText(html).slice(0, maxDescription).trimEnd() || null,
  };
}

const entities: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
function decodeEntities(value: string): string {
  return value.replace(/&(?:(lt|gt|quot|apos|amp)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (match, name?: string, decimal?: string, hex?: string) => {
    if (name) return entities[name.toLowerCase()] ?? match;
    const code = decimal ? Number(decimal) : parseInt(hex ?? "", 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function leverContent(row: Record<string, unknown>, company: string): JobContent | null {
  const title = line(row.text, 200);
  if (!title) return null;
  const categories = record(row.categories);
  const locations = Array.isArray(categories.allLocations) ? categories.allLocations.slice(0, 20) : [];
  const text = (value: unknown) => typeof value === "string" ? value.slice(0, 100_000) : "";
  const lists = Array.isArray(row.lists) ? row.lists.slice(0, 30).map(record) : [];
  const description = tidyText([
    text(row.descriptionPlain) || text(row.descriptionBodyPlain),
    ...lists.map((list) => text(list.text) + "\n" + htmlToText(text(list.content))),
    text(row.additionalPlain),
  ].filter(Boolean).join("\n\n"));
  return {
    company, title, location: uniqueLine([categories.location, ...locations], 250),
    department: line(categories.department, 120), team: line(categories.team, 120),
    commitment: line(categories.commitment, 120),
    workplaceType: row.workplaceType === "unspecified" ? null : line(row.workplaceType, 40),
    description: description.slice(0, maxDescription).trimEnd() || null,
  };
}

/** The provider's id, even when the rest of the row cannot be used. */
export function providerJobId(board: BoardRef, value: unknown): string | null {
  const id = record(value).id;
  if (board.provider === "greenhouse") return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
  return typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : null;
}

export function normalizePosting(board: BoardRef, company: string, value: unknown): JobPosting | null {
  const row = record(value);
  const id = providerJobId(board, row);
  if (!id) return null;
  const greenhouse = board.provider === "greenhouse";
  const content = greenhouse ? greenhouseContent(row, company) : leverContent(row, company);
  const url = greenhouse
    ? employerUrl(row.absolute_url)
    : `https://${board.region === "eu" ? "jobs.eu" : "jobs"}.lever.co/${board.slug}/${id}`;
  if (!content || !url) return null;
  return {
    sourceJobId: board.slug + ":" + id, url,
    postedAt: isoDate(greenhouse ? row.first_published ?? row.updated_at : row.createdAt),
    // Provider timestamps are left out, so an unchanged posting keeps its version.
    contentHash: createHash("sha256").update(JSON.stringify({ captureVersion, url, content })).digest("hex"),
    content,
  };
}

/** One text for models, embeddings and quote checks, so every quote can be found again. */
export function postingText(content: JobContent): string {
  const fields: [string, string | null][] = [
    ["Title", content.title], ["Company", content.company], ["Location", content.location],
    ["Workplace", content.workplaceType], ["Department", content.department], ["Team", content.team],
    ["Commitment", content.commitment],
  ];
  return fields.flatMap(([label, value]) => value ? [`${label}: ${value}`] : []).join("\n")
    + (content.description ? "\n\n" + content.description : "");
}
