import { parse, type DefaultTreeAdapterTypes } from "parse5";

import { cutText } from "./text";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

export type PageLink = { url: string; text: string };
export type PageText = {
  title: string | null;
  siteName: string | null;
  language: string | null;
  /** Visible paragraphs, headings and list items, without menus and footers. */
  blocks: string[];
  links: PageLink[];
  /** Text a visitor can read anywhere on the page, including the footer. */
  visibleText: string;
  mailLinks: string[];
};

const skipped = new Set(["script", "style", "template", "noscript", "svg", "iframe", "object", "canvas", "select", "textarea", "head"]);
const chrome = new Set(["nav", "footer", "header", "dialog", "form"]);
const blocks = new Set(["address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt", "figcaption", "figure", "footer",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table", "td", "th", "tr", "ul"]);

const attribute = (element: Element, name: string) => element.attrs.find((item) => item.name === name)?.value;
const isElement = (node: Node): node is Element => "tagName" in node;
const squash = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();

/** Text a visitor cannot see is not something the company published to people. */
function isHidden(element: Element) {
  if (attribute(element, "hidden") !== undefined || attribute(element, "aria-hidden") === "true") return true;
  const style = attribute(element, "style")?.replace(/\s/g, "").toLowerCase() ?? "";
  return /display:none|visibility:hidden|opacity:0(?:\.0+)?(?:;|$)|font-size:0(?:px|em|rem|%)?(?:;|$)/.test(style);
}

function isConsentNotice(element: Element) {
  return /cookie|consent|gdpr|onetrust/i.test((attribute(element, "id") ?? "") + " " + (attribute(element, "class") ?? "").slice(0, 200));
}

function headDetails(root: DefaultTreeAdapterTypes.Document) {
  const details: { title: string | null; siteName: string | null; description: string | null; language: string | null } =
    { title: null, siteName: null, description: null, language: null };
  const html = root.childNodes.find((node): node is Element => isElement(node) && node.tagName === "html");
  if (!html) return details;
  details.language = attribute(html, "lang")?.slice(0, 10).toLowerCase() || null;
  const head = html.childNodes.find((node): node is Element => isElement(node) && node.tagName === "head");
  for (const node of head?.childNodes ?? []) {
    if (!isElement(node)) continue;
    if (node.tagName === "title") {
      details.title ??= cutText(squash(node.childNodes.map((child) => "value" in child ? child.value : "").join("")), 200) || null;
    } else if (node.tagName === "meta") {
      const key = (attribute(node, "property") ?? attribute(node, "name") ?? "").toLowerCase();
      const content = squash(attribute(node, "content") ?? "");
      if (key === "og:site_name") details.siteName ??= cutText(content, 80) || null;
      if (key === "description") details.description ??= cutText(content, 500) || null;
    }
  }
  return details;
}

export function readPageText(html: string, pageUrl: string): PageText {
  const root = parse(html);
  const head = headDetails(root);
  const main: string[] = [];
  const everything: string[] = [];
  const links: PageLink[] = [];
  const mailLinks: string[] = [];
  let mainLine = "";
  let line = "";
  const flush = () => {
    const mainText = squash(mainLine);
    const text = squash(line);
    if (mainText) main.push(mainText);
    if (text) everything.push(text);
    mainLine = "";
    line = "";
  };

  // An explicit stack: page depth is not ours to trust.
  type Step = { node: Node; inChrome: boolean; link: PageLink | null } | "break";
  const stack: Step[] = [{ node: root, inChrome: false, link: null }];
  while (stack.length) {
    const step = stack.pop()!;
    if (step === "break") { flush(); continue; }
    const { node, link } = step;
    let { inChrome } = step;
    if (node.nodeName === "#text" && "value" in node) {
      line += node.value;
      if (!inChrome) mainLine += node.value;
      if (link) link.text += node.value;
      continue;
    }
    if (!("childNodes" in node)) continue;
    let currentLink = link;
    if (isElement(node)) {
      if (skipped.has(node.tagName) || isHidden(node) || isConsentNotice(node)) continue;
      if (chrome.has(node.tagName)) inChrome = true;
      const href = node.tagName === "a" ? attribute(node, "href")?.trim() : undefined;
      if (href && /^mailto:/i.test(href)) mailLinks.push(href);
      else if (href) {
        try {
          currentLink = { url: new URL(href, pageUrl).href, text: "" };
          links.push(currentLink);
        } catch { /* Not a usable link. */ }
      }
      if (blocks.has(node.tagName)) { flush(); stack.push("break"); }
      // Table cells and inline boxes would otherwise join neighbouring words.
      else { line += " "; if (!inChrome) mainLine += " "; }
    }
    for (let index = node.childNodes.length - 1; index >= 0; index -= 1) {
      stack.push({ node: node.childNodes[index]!, inChrome, link: currentLink });
    }
  }
  flush();

  const seen = new Set<string>();
  const unique = main.filter((block) => block.length > 2 && !seen.has(block) && Boolean(seen.add(block)));
  // Pages drawn by scripts have almost no text. Their published summary is
  // better than nothing, and it is still the company's own wording.
  if (head.description && unique.join("").length < 200) unique.unshift(head.description);
  return {
    title: head.title, siteName: head.siteName, language: head.language, blocks: unique,
    links: links.map(({ url, text }) => ({ url, text: squash(text).slice(0, 120) })),
    visibleText: everything.join("\n"), mailLinks,
  };
}

/** Groups neighbouring paragraphs so a quote keeps its context. */
export function chunkBlocks(blockList: string[], { size = 900, limit = 20 } = {}): string[] {
  const chunks: string[] = [];
  let current = "";
  const push = () => { if (current) chunks.push(current); current = ""; };
  for (const block of blockList) {
    for (let rest = block; rest;) {
      let part = rest;
      if (part.length > size) {
        const cut = rest.lastIndexOf(" ", size);
        part = cutText(rest, cut > size / 2 ? cut : size);
      }
      rest = rest.slice(part.length).trimStart();
      part = part.trim();
      if (current && current.length + part.length + 1 > size) push();
      current += (current ? "\n" : "") + part;
    }
  }
  push();
  return chunks.slice(0, limit);
}
