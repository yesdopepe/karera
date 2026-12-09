import { createHash } from "node:crypto";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { readPublicBoardsForIngest, type PublicLead } from "./public-leads";

type Provider = PublicLead["provider"];
const CAPTURE_VERSION = "karera-public-job-v1";
const OMIT_TAGS = new Set(["script", "style", "template", "iframe", "noscript"]);
const BLOCK_TAGS = new Set(["div", "p", "li", "ul", "ol", "br", "section", "h1", "h2", "h3"]);
export const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

const dict = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, max).trimEnd();
  return text || null;
}

function htmlText(root: DefaultTreeAdapterTypes.ParentNode) {
  let output = "";
  const stack: Array<DefaultTreeAdapterTypes.Node | "\n"> = [...root.childNodes].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if (node === "\n") { output += " "; continue; }
    if ("value" in node && node.nodeName === "#text") { output += node.value; continue; }
    if (!("childNodes" in node)) continue;
    const tag = "tagName" in node ? node.tagName : "";
    if (OMIT_TAGS.has(tag)) continue;
    if (BLOCK_TAGS.has(tag)) { output += " "; stack.push("\n"); }
    for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
  return output;
}

function greenhouseDescription(value: unknown) {
  if (typeof value !== "string") return null;
  const raw = value.slice(0, 80_000);
  const root = parseFragment(raw);
  // Greenhouse usually supplies the entire HTML fragment entity-encoded.
  const unescaped = root.childNodes.length === 1 && root.childNodes[0].nodeName === "#text" && "&lt;" === raw.trimStart().slice(0, 4)
    ? parseFragment(htmlText(root))
    : root;
  return clean(htmlText(unescaped), 4000);
}
function names(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.slice(0, 20).flatMap((row) => {
    const name = clean(dict(row).name, 120);
    return name ? [name] : [];
  }))].sort(compare);
}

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
export type CapturedJob = {
  id: string;
  provider: Provider;
  board: string;
  externalId: string;
  url: string;
  sourceEndpoint: string;
  fetchedAt: string;
  contentSha256: string;
  content: JobContent;
};
type BoardSummary =
  | { company: string; provider: Provider; board: string; status: "ok"; endpoint: string; accepted: number; rejectedRows: number }
  | { company: string; provider: Provider; board: string; status: "unavailable" };
export type JobBatch = { sources: BoardSummary[]; jobs: CapturedJob[] };

export async function captureJobs(fetcher: typeof fetch = fetch, clock: () => Date = () => new Date()): Promise<JobBatch> {
  const results = await readPublicBoardsForIngest(fetcher);
  const fetchedAt = clock().toISOString();
  const jobs: CapturedJob[] = [];
  const sources: BoardSummary[] = [];
  for (const result of results) {
    const { provider, company, slug: board } = result.source;
    if (result.status === "unavailable") { sources.push({ provider, company, board, status: result.status }); continue; }
    sources.push({ provider, company, board, status: result.status, endpoint: result.endpoint,
      accepted: result.jobs.length, rejectedRows: result.rejectedRows });
    for (const { lead, row } of result.jobs) {
      const greenhouse = provider === "Greenhouse";
      const categories = dict(row.categories);
      const content: JobContent = {
        company, title: lead.title, location: lead.location,
        department: greenhouse ? clean(names(row.departments).join("; "), 250) : clean(categories.department, 120),
        team: greenhouse ? null : clean(categories.team, 120),
        commitment: greenhouse ? null : clean(categories.commitment, 120),
        workplaceType: greenhouse ? null : clean(row.workplaceType, 120),
        description: greenhouse ? greenhouseDescription(row.content)
          : clean(row.descriptionPlain, 4000) ?? clean(row.descriptionBodyPlain, 4000),
      };
      jobs.push({
        id: lead.id, provider, board, externalId: lead.id.slice(lead.id.lastIndexOf(":") + 1), url: lead.url,
        sourceEndpoint: result.endpoint, fetchedAt,
        contentSha256: sha256(JSON.stringify({ schema: CAPTURE_VERSION, url: lead.url, content })), content,
      });
    }
  }
  return { sources, jobs: jobs.sort((a, b) => compare(a.id, b.id)) };
}

export function freezeBenchmark(batch: JobBatch, samplePerBoard: number | null = null) {
  if (batch.sources.some((source) => source.status !== "ok")) throw new Error("Cannot freeze a corpus from unavailable sources");
  if (samplePerBoard !== null && (!Number.isInteger(samplePerBoard) || samplePerBoard < 1 || samplePerBoard > 500)) {
    throw new Error("Sample size per board must be from 1 to 500");
  }
  const jobs = samplePerBoard === null ? batch.jobs : batch.sources.flatMap(({ board, provider }) =>
    batch.jobs.filter((job) => job.board === board && job.provider === provider)
      .sort((a, b) => compare(sha256("q1-public-jobs-v1:" + a.id), sha256("q1-public-jobs-v1:" + b.id)))
      .slice(0, samplePerBoard),
  );
  if (!jobs.length) throw new Error("Cannot freeze an empty corpus");
  const selected = jobs.slice().sort((a, b) => compare(a.id, b.id)).map(({ content, ...job }) => {
    // Description is neither a label nor needed in a public metadata corpus.
    // Keep a fingerprint of the complete normalized snapshot for provenance;
    // issue a separate, independently reproducible metadata digest.
    const { description, ...metadata } = content;
    void description;
    return { ...job, metadata };
  });
  const manifest = { schema: CAPTURE_VERSION, samplePerBoard, sources: batch.sources, jobs: selected };
  return { ...manifest, manifestSha256: sha256(JSON.stringify(manifest)) };
}
