import { createHash } from "node:crypto";
import { parse, type DefaultTreeAdapterTypes } from "parse5";

const docker = {
  id: "docker-container-tooling",
  company: "Docker",
  role: "Container tooling engineering",
  factUrl: "https://docs.docker.com/engine/",
  companyUrl: "https://www.docker.com/company/",
  careersUrl: "https://www.docker.com/careers/",
  careersLabel: "Join our Team",
  claim: "Docker documents Engine as a client-server system with a daemon, APIs, and a command-line client.",
} as const;

const lead = "Docker Engine is an open source containerization technology for building and containerizing your applications. Docker Engine acts as a client-server application with:";
const components = [
  "A server with a long-running daemon process dockerd.",
  "APIs which specify interfaces that programs can use to talk to and instruct the Docker daemon.",
  "A command line interface (CLI) client docker.",
] as const;
const apiParagraph = "The CLI uses Docker APIs to control or interact with the Docker daemon through scripting or direct CLI commands. Many other Docker applications use the underlying API and CLI. The daemon creates and manages Docker objects, such as images, containers, networks, and volumes.";
const maxSourceBytes = 750_000;

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
type SourceDocument = Readonly<{ url: string; html: string }>;
const excluded = new Set(["aside", "del", "footer", "iframe", "nav", "noscript", "object", "s", "script", "strike", "style", "svg", "template"]);
const children = (node: Node): readonly Node[] => "childNodes" in node ? node.childNodes : [];
const attr = (element: Element, name: string) => element.attrs.find((item) => item.name === name)?.value;
const visible = (node: Node) => !("tagName" in node) || (!excluded.has(node.tagName) &&
  attr(node, "hidden") === undefined && attr(node, "inert") === undefined &&
  attr(node, "aria-hidden")?.toLowerCase() !== "true" &&
  !/\b(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr(node, "style") ?? ""));
const isElement = (node: Node): node is Element => "tagName" in node && visible(node);

function scopedNodes(root: Node): Node[] {
  const nodes: Node[] = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (!visible(node)) continue;
    nodes.push(node);
    const descendants = children(node);
    for (let i = descendants.length - 1; i >= 0; --i) stack.push(descendants[i]);
  }
  return nodes;
}

function normalizedText(root: Node) {
  return scopedNodes(root).flatMap((node) => "value" in node ? [node.value] : [])
    .join("").normalize("NFC").replace(/\s+/gu, " ").trim();
}

function findMain(source: SourceDocument, expectedUrl: string, heading: string) {
  if (source.url !== expectedUrl || Buffer.byteLength(source.html, "utf8") > maxSourceBytes) return null;
  const mains = scopedNodes(parse(source.html)).filter(isElement).filter((node) => node.tagName === "main");
  if (mains.length !== 1) return null;
  const nodes = scopedNodes(mains[0]).filter(isElement);
  const headings = nodes.filter((node) => node.tagName === "h1");
  return headings.length === 1 && normalizedText(headings[0]) === heading ? nodes : null;
}

function factFragments(fact: SourceDocument): readonly string[] | null {
  const nodes = findMain(fact, docker.factUrl, "Docker Engine");
  const starts = nodes?.filter((node) => node.tagName === "p" && normalizedText(node) === lead);
  if (!starts || starts.length !== 1 || !starts[0].parentNode) return null;
  const siblings = children(starts[0].parentNode).filter(isElement);
  const i = siblings.indexOf(starts[0]);
  const list = siblings[i + 1];
  const following = siblings[i + 2];
  if (list?.tagName !== "ul" || following?.tagName !== "p" || normalizedText(following) !== apiParagraph) return null;
  const items = children(list).filter(isElement);
  if (items.length !== components.length || items.some(
    (node, index) => node.tagName !== "li" || normalizedText(node) !== components[index],
  )) return null;
  return [lead, ...components, apiParagraph];
}

function browseChannel(company: SourceDocument | undefined) {
  const official = company && findMain(company, docker.companyUrl, "Our Company");
  const matches = official?.filter((node) => node.tagName === "a" && normalizedText(node) === docker.careersLabel);
  if (!matches || matches.length !== 1 || attr(matches[0], "href") !== docker.careersUrl ||
      attr(matches[0], "aria-labelledby") !== undefined ||
      (attr(matches[0], "aria-label") !== undefined && attr(matches[0], "aria-label") !== docker.careersLabel)) return null;
  return {
    id: "docker-careers",
    kind: "careers-page",
    label: docker.careersLabel,
    url: docker.careersUrl,
    sourceUrl: docker.companyUrl,
    verification: "linked-from-official-site",
    fragments: [docker.careersLabel, docker.careersUrl],
    email: null,
    canSend: false,
  } as const;
}

/** Only fixed IDs select a server-owned fetch plan; user URLs are never input. */
export function reviewedSourcePlan(id: unknown) {
  return id === docker.id ? {
    id: docker.id, factUrl: docker.factUrl, companyUrl: docker.companyUrl,
  } : null;
}

/**
 * Prepare a browse-only preview from bounded HTML supplied by a trusted,
 * fixed-source reader. URL equality here does not authenticate caller-supplied
 * bytes. This pure adapter performs no network, persistence or delivery.
 */
export function prepareReviewedSourcePreview(id: unknown, input: { fact: SourceDocument; company?: SourceDocument }) {
  if (id !== docker.id) return { state: "unsupported" } as const;
  const fragments = factFragments(input.fact);
  if (!fragments) return { state: "unsupported" } as const;
  return {
    state: "available",
    id: docker.id,
    company: docker.company,
    role: docker.role,
    claim: docker.claim,
    evidence: {
      url: docker.factUrl,
      fragments: fragments.map((text) => ({
        text,
        sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      })),
    },
    channel: browseChannel(input.company),
    canSend: false,
  } as const;
}
