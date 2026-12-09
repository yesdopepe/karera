import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { isLeverBoard, isLeverPostingId, leverBoards } from "./lever-boards";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
export type LeverRequiredness = "required" | "optional" | "unverified";
export type LeverFieldKind = "text" | "long text" | "date" | "file upload" | "single choice" | "multiple choice" | "location widget" | "other";
export type LeverMapping = "fullName" | "email" | "phone" | "linkedinUrl" | "portfolioUrl";
export type LeverFormQuestion = {
  id: string;
  label: string;
  requiredness: LeverRequiredness;
  kind: LeverFieldKind;
  choiceCount?: number;
  mapping: LeverMapping | null;
};
export type LeverFormResult =
  | { status: "ready"; questions: LeverFormQuestion[]; url: string }
  | { status: "not_found" | "unavailable" | "unverified" };

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DOM_NODES = 50_000;
const MAX_FIELDS = 120;
const HTML = "http://www.w3.org/1999/xhtml";
const SKIPPED = new Set(["script", "style", "template", "noscript"]);
const NON_ANSWERS = new Set(["hidden", "submit", "button", "reset", "image"]);

function isElement(node: Node): node is Element {
  return "tagName" in node && node.namespaceURI === HTML;
}

function attr(node: Element, key: string): string | undefined {
  return node.attrs.find(({ name }) => name === key)?.value;
}

function hasClass(node: Element, name: string): boolean {
  return (attr(node, "class") ?? "").split(/\s+/).includes(name);
}

// parse5 only constructs a DOM tree. Neither scripts nor subresources execute.
function walk(root: Node): Node[] {
  const result: Node[] = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if ("tagName" in node && (!isElement(node) || SKIPPED.has(node.tagName))) continue;
    result.push(node);
    if (result.length > MAX_DOM_NODES) throw new Error("Oversize form tree");
    if ("childNodes" in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    }
  }
  return result;
}

function cleanLabel(root: Element): string {
  // Exclude requiredness markers and policy-link details from labels.
  const segments: string[] = [];
  for (const node of walk(root)) {
    if (!("value" in node) || node.nodeName !== "#text") continue;
    let parent = node.parentNode;
    let excluded = false;
    while (parent !== root && parent && isElement(parent)) {
      if (hasClass(parent, "required") || parent.tagName === "small") {
        excluded = true;
        break;
      }
      parent = parent.parentNode;
    }
    if (!excluded) segments.push(node.value);
  }
  return segments.join(" ").replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, 300);
}

function inputType(input: Element): string {
  return (attr(input, "type") ?? "text").toLowerCase();
}

function isAnswer(node: Element): boolean {
  if (!["input", "select", "textarea"].includes(node.tagName) ||
      (node.tagName === "input" && NON_ANSWERS.has(inputType(node)))) return false;
  let hidden = false;
  for (let cur: Element | null = node; cur && cur.tagName !== "form";
    cur = cur.parentNode && isElement(cur.parentNode) ? cur.parentNode : null) {
    if (attr(cur, "disabled") !== undefined) return false;
    if (attr(cur, "hidden") !== undefined || attr(cur, "aria-hidden") === "true" ||
        /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr(cur, "style") ?? "")) {
      if (cur !== node) return false;
      hidden = true;
    }
  }
  // The actual file input can be hidden behind a visible upload trigger.
  return !hidden || (node.tagName === "input" && inputType(node) === "file" && attr(node, "name") === "resume");
}

function section(node: Element, form: Element): Element | undefined {
  let parent = node.parentNode;
  while (parent !== form && parent && isElement(parent)) {
    if (hasClass(parent, "application-question") || hasClass(parent, "application-additional")) return parent;
    parent = parent.parentNode;
  }
  return undefined;
}

function container(node: Element, group: Element): Element {
  let parent = node.parentNode;
  while (parent !== group && parent && isElement(parent)) {
    if (hasClass(parent, "application-field")) return parent;
    parent = parent.parentNode;
  }
  return group;
}

function isCanonicalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const [empty, board, posting, apply, extra] = parsed.pathname.split("/");
    return empty === "" && extra === undefined && apply === "apply" && isLeverBoard(board) &&
      isLeverPostingId(posting) && url === `https://${leverBoards[board].postingHost}/${board}/${posting}/apply`;
  } catch {
    return false;
  }
}

function shape(node: Element): Pick<LeverFormQuestion, "kind" | "choiceCount"> {
  if (node.tagName === "textarea") return { kind: "long text" };
  if (node.tagName === "select") {
    const options = walk(node).filter(isElement).filter((el) => el.tagName === "option" &&
      attr(el, "disabled") === undefined && attr(el, "value") !== "" &&
      !(el.parentNode && isElement(el.parentNode) && el.parentNode.tagName === "optgroup" &&
        attr(el.parentNode, "disabled") !== undefined));
    return { kind: attr(node, "multiple") === undefined ? "single choice" : "multiple choice", choiceCount: options.length };
  }
  const type = inputType(node);
  if (type === "file") return { kind: "file upload" };
  if (type === "date") return { kind: "date" };
  if (type === "radio" || type === "checkbox") return { kind: type === "radio" ? "single choice" : "multiple choice" };
  if (type === "text" && attr(node, "name") === "location" && attr(node, "data-qa") === "location-input") return { kind: "location widget" };
  if (["text", "email", "tel", "url", "number"].includes(type)) return { kind: "text" };
  return { kind: "other" };
}

function approvedMapping(input: Element, label: string, known: boolean): LeverMapping | null {
  if (!known || input.tagName !== "input" || attr(input, "readonly") !== undefined) return null;
  const name = attr(input, "name"), qa = attr(input, "data-qa"), type = inputType(input);
  const key = label.toLowerCase();
  if (name === "name" && qa === "name-input" && type === "text" && key === "full name") return "fullName";
  if (name === "email" && qa === "email-input" && type === "email" && ["email", "email address"].includes(key)) return "email";
  if (name === "phone" && qa === "phone-input" && ["tel", "text"].includes(type) && ["phone", "phone number"].includes(key)) return "phone";
  if (name === "urls[LinkedIn]" && ["url", "text"].includes(type) && key === "linkedin url") return "linkedinUrl";
  if (name === "urls[Portfolio]" && ["url", "text"].includes(type) && key === "portfolio url") return "portfolioUrl";
  return null;
}

function explicitlyConditional(label: string, elements: readonly Element[]): boolean {
  return /\bif\s+(?:you\s+(?:select(?:ed)?|choose|chose)\s+)?(?:other|yes|no|applicable)\b/i.test(label)
    || elements.some((el) => ["data-condition", "data-show-if", "data-conditional", "data-depends-on"].some((key) => attr(el, key) !== undefined));
}

export function parseLeverApplicationForm(html: string, expectedUrl: string): LeverFormResult {
  if (!isCanonicalUrl(expectedUrl) || html.length > MAX_BYTES) return { status: "unverified" };
  try {
    const elements = walk(parse(html, { scriptingEnabled: true })).filter(isElement);
    const urls = elements.filter((el) => el.tagName === "meta" && attr(el, "property") === "og:url");
    const forms = elements.filter((el) => el.tagName === "form" && attr(el, "id") === "application-form");
    if (urls.length !== 1 || attr(urls[0], "content") !== expectedUrl || forms.length !== 1 ||
        (attr(forms[0], "method") ?? "").toLowerCase() !== "post") return { status: "unverified" };
    const form = forms[0];
    const controls = walk(form).filter(isElement).filter(isAnswer);
    if (!controls.length || controls.length > MAX_FIELDS) return { status: "unverified" };
    const groups = new Map<Element, Element[]>();
    for (const input of controls) {
      const group = section(input, form) ?? input;
      let inputs = groups.get(group);
      if (!inputs) { inputs = []; groups.set(group, inputs); }
      inputs.push(input);
    }
    const questions: LeverFormQuestion[] = [];
    const groupedMappings = new Map<LeverMapping, number>();
    for (const [group, inputs] of groups) {
      const groupNodes = walk(group).filter(isElement);
      const labelNode = groupNodes.find((el) => hasClass(el, "application-label"));
      const markers = groupNodes.filter((el) => hasClass(el, "required"));
      // Multi-input groups only collapse where the static HTML proves a radio/
      // checkbox choice set. Other multi-control groups are kept for review.
      const radioSet = inputs.every((el) => el.tagName === "input" && inputType(el) === "radio") &&
        Boolean(attr(inputs[0], "name")) && new Set(inputs.map((el) => attr(el, "name"))).size === 1;
      const checkboxSet = inputs.every((el) => el.tagName === "input" && inputType(el) === "checkbox") &&
        Boolean(attr(inputs[0], "name")) && new Set(inputs.map((el) => attr(el, "name"))).size === 1;
      const grouped = radioSet || checkboxSet;
      const bundles = grouped ? [inputs] : inputs.map((input) => [input]);
      for (const bundle of bundles) {
        const first = bundle[0];
        const consent = attr(first, "name")?.startsWith("consent[");
        const altLabel = consent ? groupNodes.find((el) => hasClass(el, "application-answer-alternative")) : undefined;
        const label = (labelNode || altLabel) ? cleanLabel((labelNode ?? altLabel)!) : "Unlabeled form field";
        const required = markers.length > 0 || hasClass(container(first, group), "required-field") ||
          bundle.some((el) => attr(el, "required") !== undefined || attr(el, "aria-required") === "true");
        const conflict = required && bundle.some((el) => attr(el, "aria-required") === "false");
        const description: Pick<LeverFormQuestion, "kind" | "choiceCount"> = grouped
          ? { kind: radioSet ? "single choice" : "multiple choice", choiceCount: bundle.length }
          : shape(first);
        const known = (Boolean(labelNode || altLabel) && label.length > 0 && !conflict &&
          (inputs.length === 1 || grouped) && description.kind !== "other" &&
          !explicitlyConditional(label, [group, container(first, group), ...bundle]));
        const mapping = !grouped && !consent ? approvedMapping(first, label, known) : null;
        if (mapping) groupedMappings.set(mapping, 1 + (groupedMappings.get(mapping) ?? 0));
        questions.push({
          id: "lever-" + (questions.length + 1), label: label || "Unlabeled form field", ...description,
          requiredness: !known ? "unverified" : required ? "required" : "optional", mapping,
        });
      }
    }
    if (questions.length > MAX_FIELDS) return { status: "unverified" };
    // Duplicate fields are ambiguous; no copy suggestion on either entry.
    return { status: "ready", url: expectedUrl, questions: questions.map((q) =>
      q.mapping && groupedMappings.get(q.mapping) !== 1 ? { ...q, mapping: null } : q) };
  } catch {
    return { status: "unverified" };
  }
}

async function readHtml(response: Response): Promise<string> {
  if (!response.body || !/^text\/html(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "") ||
      Number(response.headers.get("content-length")) > MAX_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Unexpected Lever response");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let count = 0, html = "", finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > MAX_BYTES) throw new Error("Oversize Lever response");
      html += decoder.decode(value, { stream: true });
    }
    finished = true;
    return html + decoder.decode();
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function makeLeverApplicationFormReader(fetcher: typeof fetch) {
  return async (board: string, postingId: string): Promise<LeverFormResult> => {
    if (!isLeverBoard(board) || !isLeverPostingId(postingId)) return { status: "not_found" };
    const url = `https://${leverBoards[board].postingHost}/${board}/${postingId}/apply`;
    try {
      const response = await fetcher(url, {
        method: "GET", headers: { Accept: "text/html" }, credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(5_000), cache: "no-store",
      });
      if (!response.ok || response.redirected || (response.url && response.url !== url)) {
        await response.body?.cancel().catch(() => {});
        return { status: !response.redirected && [404, 410].includes(response.status) ? "not_found" : "unavailable" };
      }
      return parseLeverApplicationForm(await readHtml(response), url);
    } catch {
      return { status: "unavailable" };
    }
  };
}

export async function getLeverApplicationForm(board: string, postingId: string): Promise<LeverFormResult> {
  return makeLeverApplicationFormReader(fetch)(board, postingId);
}
