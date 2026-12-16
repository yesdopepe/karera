import { createHash } from "node:crypto";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { z } from "zod";

import { claimSchema, pilotSource, themeSource, toneSchema } from "./pilot";
import { prepareReviewedSourcePreview, reviewedSourcePlan } from "./reviewed-sources";

const aboutUrl = "https://ikas.com/tr/hakkimizda";
const careersUrl = "https://ikas.hrpanda.co/tr";
const byteLimit = 750_000;
const timeoutMs = 4_000;
const sourceCatalog = {
  "api-docs": {
    url: pilotSource.url,
    label: pilotSource.label,
    anchors: [
      "ikas provides API's to make it possible for customers to create their custom integrations with Private Apps.",
      "--request POST 'https://api.myikas.com/api/v1/admin/graphql'",
    ],
  },
  "theme-docs": {
    url: themeSource.url,
    label: themeSource.label,
    anchors: [
      "Themes are the building block of ikas storefronts.",
      "This version of the docs is only for early access and beta testers.",
    ],
  },
  "company-about": { url: aboutUrl, label: "ikas official company website", anchors: [] },
} as const;

export function reviewedTopic(claim: ResearchInput["claim"]) {
  const id = claim === "documented-api" ? "api-docs" : claim === "documented-theme" ? "theme-docs" : null;
  if (!id) return null;
  const source = sourceCatalog[id];
  const content = source.anchors.join("\n");
  return { id, url: source.url, content, hash: sha256(content),
    chunks: source.anchors.map((text) => ({ text, hash: sha256(text) })) };
}

export const researchInput = z.object({ claim: claimSchema, tone: toneSchema }).strict();
export type ResearchInput = z.infer<typeof researchInput>;
type SourceId = keyof typeof sourceCatalog;
type Node = DefaultTreeAdapterTypes.Node;
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

export type SourceCapture = {
  id: SourceId;
  url: string;
  label: string;
  capturedAt: string;
  responseHash: string;
  contentHash: string;
  content: string;
  chunks: Array<{ hash: string; text: string }>;
};

export type OfficialChannel = {
  id: "ikas-careers";
  kind: "careers-page";
  label: "ikas careers page";
  url: typeof careersUrl;
  sourceUrl: typeof aboutUrl;
  verification: "linked-from-official-site";
  confidence: "high";
  email: null;
  canSend: false;
};

export type ContactCandidate = OfficialChannel | {
  id: string;
  kind: "mailbox";
  email: string;
  provider: string;
  sourceUrl: string;
  confidence: number;
  verification: "unverified" | "risky" | "invalid" | "verified";
};

// A future contact vendor reports candidates only. It cannot send, change the
// approved company identity, or turn its own confidence into send permission.
export interface ContactDiscoveryProvider<T extends ContactCandidate = ContactCandidate> {
  discover(input: { company: "ikas"; evidence: SourceCapture | null }): Promise<readonly T[]>;
}

const nonContent = new Set(["script", "style", "template", "noscript", "iframe", "object"]);
const excluded = new Set([...nonContent, "del", "s", "strike", "svg"]);

function childNodes(node: Node): readonly Node[] {
  return "childNodes" in node ? node.childNodes : [];
}

function ignored(node: Node) {
  return "tagName" in node && (excluded.has(node.tagName) ||
    node.attrs.some((attr) => attr.name === "hidden" || (attr.name === "aria-hidden" && attr.value === "true")));
}

function* elements(root: Node): Generator<DefaultTreeAdapterTypes.Element> {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (ignored(node)) continue;
    if ("tagName" in node) yield node;
    const children = childNodes(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

function sourceText(root: Node, skip = ignored) {
  const text: string[] = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (skip(node)) continue;
    if ("value" in node) text.push(node.value);
    const children = childNodes(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return text.join(" ").normalize("NFC").replace(/\s+/gu, " ");
}

// Only the official footer may confirm a browse-only destination. Check the
// static markup, not computed CSS; hidden variants are not corroboration.
function unavailableChannelNode(node: Node) {
  return ignored(node) || ("tagName" in node && node.attrs.some(({ name, value }) =>
    name === "inert" || ((name === "aria-hidden" || name === "aria-disabled") && value.trim().toLowerCase() === "true") ||
    (name === "style" && /\b(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(value))));
}

// Inert, ARIA flags, and inline styles must not erase a possibly visible
// qualifier from the link label. Only omit explicitly hidden or non-content markup.
function notRenderedChannelText(node: Node) {
  return "tagName" in node &&
    (nonContent.has(node.tagName) || node.attrs.some(({ name }) => name === "hidden"));
}

function confirmedCareersLink(document: Node) {
  const stack = [{ node: document, inFooter: false }];
  let confirmed = false;
  while (stack.length) {
    const { node, inFooter } = stack.pop()!;
    if (unavailableChannelNode(node)) continue;
    if (inFooter && "tagName" in node && node.tagName === "a") {
      const attr = (name: string) => node.attrs.find((item) => item.name === name)?.value;
      const text = sourceText(node, unavailableChannelNode).trim();
      const authoredText = sourceText(node, notRenderedChannelText).trim();
      const label = attr("aria-label");
      if (text === "Kariyer" || authoredText === "Kariyer" || label === "Kariyer") {
        if (text !== "Kariyer" || authoredText !== text || (label !== undefined && label !== text) ||
            attr("aria-labelledby") !== undefined || attr("download") !== undefined ||
            attr("href") !== careersUrl) return false;
        confirmed = true;
      }
    }
    const inside = inFooter || ("tagName" in node && node.tagName === "footer");
    for (const child of childNodes(node)) stack.push({ node: child, inFooter: inside });
  }
  return confirmed;
}

function collectFragments(id: SourceId, data: Uint8Array): string[] {
  const document = parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  if (id === "company-about") return confirmedCareersLink(document) ? [careersUrl] : [];
  const article = [...elements(document)].find(({ tagName }) => tagName === "article");
  if (!article) return [];
  // Persist only the short reviewed fragments, but first require the affirmative
  // sentences that support them. An isolated substring can also occur in a
  // withdrawal notice. A wording change needs review, not a guessed paraphrase.
  const pieces = sourceCatalog[id].anchors;
  const paragraphs = [...elements(article)].filter((node) => node.tagName === "p")
    .map((node) => sourceText(node).trim().replace(/ +\./g, "."));
  const content = sourceText(article);
  // If an older sample is still present alongside a withdrawal notice,
  // fail closed. These explicit markers are not a general entailment check.
  if (/\b(?:no longer|retired|deprecated|discontinued|withdrawn|unsupported|not supported|not available)\b/i.test(content)) return [];
  function supportedSentence(sentence: string, anchor: string) {
    return content.split(anchor).length === 2 && paragraphs.some((text) =>
      text === sentence || text.startsWith(sentence + " ") || text.endsWith(". " + sentence) ||
      text.includes(". " + sentence + " "));
  }
  if (id === "api-docs") {
    if (!supportedSentence(pieces[0], "custom integrations with Private Apps") ||
        paragraphs.some((text) => text.includes("/api/v1/admin/graphql"))) return [];
    const post = pieces[1] + " ";
    if (![...elements(article)].some((node) => {
      if (node.tagName !== "code") return false;
      const code = sourceText(node).trim() + " ";
      return code.startsWith("curl " + post) || code.startsWith("curl --location " + post);
    })) return [];
  } else {
    if (!supportedSentence(pieces[0], "building block of ikas storefronts") ||
        !supportedSentence(pieces[1], "only for early access and beta testers")) return [];
  }
  return [...pieces];
}

async function boundedBytes(response: Response): Promise<Uint8Array | null> {
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  const length = Number(response.headers.get("content-length"));
  // A byte range can contain the reviewed excerpt but omit a later
  // withdrawal or conflicting careers link. Only accept a full-page GET.
  if (response.status !== 200 || response.headers.has("content-range") ||
      mime !== "text/html" || length > byteLimit || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.length;
      if (total > byteLimit) {
        await reader.cancel();
        return null;
      }
      chunks.push(next.value);
    }
    return Buffer.concat(chunks, total);
  } finally {
    reader.releaseLock();
  }
}

async function readOfficialBytes(url: string, fetcher: typeof fetch): Promise<Uint8Array | null> {
  try {
    const response = await fetcher(url, {
      method: "GET", redirect: "error", cache: "no-store", credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "text/html" },
    });
    if (response.redirected || (response.url !== "" && response.url !== url)) {
      await response.body?.cancel();
      return null;
    }
    return await boundedBytes(response);
  } catch {
    return null;
  }
}

/** Only the server-selected catalog reaches this GET. Never follows redirects. */
export async function readOfficialSource(
  id: SourceId, fetcher: typeof fetch = fetch, now: () => Date = () => new Date(),
): Promise<{ state: "available"; capture: SourceCapture } | { state: "unavailable" | "unsupported" }> {
  const source = sourceCatalog[id];
  try {
    const data = await readOfficialBytes(source.url, fetcher);
    if (data === null) return { state: "unavailable" };
    const fragments = collectFragments(id, data);
    if (!fragments.length) return { state: "unsupported" };
    const content = fragments.join("\n");
    return { state: "available", capture: {
      id, url: source.url, label: source.label, capturedAt: now().toISOString(),
      responseHash: sha256(data), contentHash: sha256(content), content,
      chunks: fragments.map((text) => ({ hash: sha256(text), text })),
    } };
  } catch {
    // Fail closed without logging third-party HTML or network errors.
    return { state: "unavailable" };
  }
}

export const officialChannelProvider: ContactDiscoveryProvider<OfficialChannel> = {
  async discover({ evidence }) {
    return evidence?.id === "company-about" && evidence.url === aboutUrl &&
      evidence.chunks.length === 1 && evidence.chunks[0]?.text === careersUrl
      ? [{
        id: "ikas-careers", kind: "careers-page", label: "ikas careers page",
        url: careersUrl, sourceUrl: aboutUrl, verification: "linked-from-official-site",
        confidence: "high", email: null, canSend: false,
      }]
      : [];
  },
};

export async function gatherIkasResearch(input: ResearchInput, fetcher: typeof fetch = fetch) {
  if (input.claim === "hiring-claim") return { state: "unsupported" } as const;
  const [facts, about] = await Promise.all([
    readOfficialSource(input.claim === "documented-api" ? "api-docs" : "theme-docs", fetcher),
    readOfficialSource("company-about", fetcher),
  ]);
  if (facts.state !== "available") return { state: facts.state } as const;
  const channelCapture = about.state === "available" ? about.capture : null;
  const [channel] = await officialChannelProvider.discover({ company: "ikas", evidence: channelCapture });
  return { state: "available", factCapture: facts.capture, channelCapture, channel: channel ?? null } as const;
}

/** Read-only research; no personal context, persistence, recipients or draft. */
export async function gatherReviewedCompanyPreview(id: unknown, fetcher: typeof fetch = fetch) {
  const plan = reviewedSourcePlan(id);
  if (!plan) return { state: "unsupported" } as const;
  const [factBytes, companyBytes] = await Promise.all([
    readOfficialBytes(plan.factUrl, fetcher),
    readOfficialBytes(plan.companyUrl, fetcher),
  ]);
  function decode(bytes: Uint8Array | null) {
    try { return bytes === null ? null : new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return null; }
  }
  if (factBytes === null) return { state: "unavailable" } as const;
  const fact = decode(factBytes);
  if (fact === null) return { state: "unavailable" } as const;
  const company = decode(companyBytes);
  const preview = prepareReviewedSourcePreview(plan.id, {
    fact: { url: plan.factUrl, html: fact },
    ...(company === null ? {} : { company: { url: plan.companyUrl, html: company } }),
  });
  if (preview.state !== "available") return preview;
  const companySource = company === null || companyBytes === null
    ? { status: "not-checked", url: plan.companyUrl } as const
    : {
      status: preview.channel ? "careers-link-confirmed" : "careers-link-unconfirmed",
      url: plan.companyUrl,
      responseSha256: sha256(companyBytes),
    } as const;

  // Public evidence only. The check records what this response supported, not
  // a signed attestation, vacancy, employer contact or saved approval.
  return {
    ...preview,
    sourceCheck: {
      schema: "karera-public-source-check/v1",
      targetId: preview.id,
      checkedAt: new Date().toISOString(),
      claim: preview.claim,
      documentation: {
        url: preview.evidence.url,
        responseSha256: sha256(factBytes),
        reviewedExcerpts: preview.evidence.fragments,
      },
      companySource,
      careersLink: preview.channel ? { url: preview.channel.url, label: preview.channel.label, browseOnly: true } : null,
      vacancyVerified: false,
      draftPrepared: false,
      canSend: false,
    },
  } as const;
}

export type ReviewedCompanyPreview = Awaited<ReturnType<typeof gatherReviewedCompanyPreview>>;
