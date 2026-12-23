import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

const omitted = new Set(["script", "style", "template", "iframe", "noscript"]);
const blocks = new Set(["address", "article", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ol", "p", "section", "table", "tr", "ul"]);

type Node = DefaultTreeAdapterTypes.Node;

/** Plain text with line breaks and list markers. No markup survives. */
export function htmlToText(html: string): string {
  const parts: string[] = [];
  // An explicit stack: employer HTML can be nested deeper than the call stack.
  const stack: (Node | string)[] = [parseFragment(html)];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === "string") { parts.push(node); continue; }
    if (node.nodeName === "#text" && "value" in node) { parts.push(node.value.replace(/\s+/g, " ")); continue; }
    if (!("childNodes" in node)) continue;
    const tag = "tagName" in node ? node.tagName : "";
    if (omitted.has(tag)) continue;
    if (tag === "br") { parts.push("\n"); continue; }
    if (tag === "li") { parts.push("\n- "); stack.push("\n"); }
    if (blocks.has(tag)) { parts.push("\n"); stack.push("\n"); }
    for (let index = node.childNodes.length - 1; index >= 0; index -= 1) stack.push(node.childNodes[index]!);
  }
  return tidyText(parts.join(""));
}

/** Removes control characters and extra blank lines but keeps paragraphs. */
export function tidyText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/gu, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, (character) => character === "\n" ? "\n" : "")
    .split("\n").map((line) => line.trim())
    // A list marker whose text sat in its own block.
    .join("\n").replace(/^-\n+(?=\S)/gm, "- ")
    .replace(/^-$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
