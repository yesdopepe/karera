import { parse, type DefaultTreeAdapterTypes } from "parse5";
import type { EducationKey } from "../../app/account/application-preview/greenhouse/answers";
import { isLeverBoard, isLeverPostingId, leverBoards } from "./lever-boards";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
export type LeverRequiredness = "required" | "optional" | "unverified";
export type LeverFieldKind = "text" | "long text" | "date" | "file upload" | "single choice" | "multiple choice" | "location widget" | "other";
export type LeverMapping = "fullName" | "email" | "phone" | "linkedinUrl" | "portfolioUrl" | "currentEmployer" | EducationKey;
export type LeverFormQuestion = {
  id: string;
  label: string;
  requiredness: LeverRequiredness;
  kind: LeverFieldKind;
  choiceCount?: number;
  mapping: LeverMapping | null;
  choiceLabels?: readonly string[];
  acceptsExpectedBachelorYear?: true;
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

function cleanLabel(root: Element, nativeLabel = false): string {
  // Native labels keep visible small-print qualifiers. Lever display labels omit policy details.
  const segments: string[] = [];
  for (const node of walk(root)) {
    if (!("value" in node) || node.nodeName !== "#text") continue;
    let parent = node.parentNode;
    let excluded = false;
    while (parent !== root && parent && isElement(parent)) {
      if (hasClass(parent, "required") || (nativeLabel ? isHidden(parent) : parent.tagName === "small")) {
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

function isHidden(node: Element): boolean {
  return attr(node, "hidden") !== undefined || attr(node, "aria-hidden") === "true" ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr(node, "style") ?? "");
}

function isAnswer(node: Element): boolean {
  if (!["input", "select", "textarea"].includes(node.tagName) ||
      (node.tagName === "input" && NON_ANSWERS.has(inputType(node)))) return false;
  let hidden = false;
  for (let cur: Element | null = node; cur && cur.tagName !== "form";
    cur = cur.parentNode && isElement(cur.parentNode) ? cur.parentNode : null) {
    if (attr(cur, "disabled") !== undefined || attr(cur, "aria-disabled") === "true") return false;
    if (isHidden(cur)) {
      if (cur !== node) return false;
      hidden = true;
    }
  }
  // The actual file input can be hidden behind a visible upload trigger.
  return !hidden || (node.tagName === "input" && inputType(node) === "file" && attr(node, "name") === "resume");
}

function nativeReviewLabel(input: Element, group: Element, idCounts: ReadonlyMap<string, number>,
  labelsForId: ReadonlyMap<string, readonly Element[]>) {
  const id = attr(input, "id");
  if (!id || idCounts.get(id) !== 1 || attr(input, "form") !== undefined ||
      ["aria-label", "aria-labelledby", "aria-describedby"].some((key) => attr(input, key) !== undefined)) return undefined;
  const labels = labelsForId.get(id);
  if (labels?.length !== 1) return undefined;
  for (let cur: Element | null = labels[0]; cur;
    cur = cur.parentNode && isElement(cur.parentNode) ? cur.parentNode : null) {
    if (isHidden(cur)) return undefined;
    if (cur === group) return labels[0];
  }
  return undefined;
}

function section(node: Element, form: Element): Element | undefined {
  let parent = node.parentNode;
  while (parent !== form && parent && isElement(parent)) {
    if (hasClass(parent, "application-question") || hasClass(parent, "application-additional")) return parent;
    parent = parent.parentNode;
  }
  return undefined;
}

// Required and conditional evidence may sit outside .application-field or
// inside a nested wrapper. Follow every answer up to its own question, not
// unrelated siblings. Stop at shared ancestors for grouped choices.
function fieldScope(inputs: readonly Element[], group: Element): Element[] {
  const scope = new Set([group]);
  for (const input of inputs) {
    for (let cur: Element | null = input; cur && !scope.has(cur);
      cur = cur.parentNode && isElement(cur.parentNode) ? cur.parentNode : null) {
      scope.add(cur);
    }
  }
  return [...scope];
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

function enabledOptions(select: Element): Element[] {
  return walk(select).filter(isElement).filter((el) => el.tagName === "option" &&
    attr(el, "disabled") === undefined && attr(el, "hidden") === undefined &&
    attr(el, "aria-disabled") !== "true" && attr(el, "value") !== "" &&
    !(el.parentNode && isElement(el.parentNode) && el.parentNode.tagName === "optgroup" &&
      (attr(el.parentNode, "disabled") !== undefined || attr(el.parentNode, "hidden") !== undefined ||
       attr(el.parentNode, "aria-disabled") === "true")));
}

function shape(node: Element): Pick<LeverFormQuestion, "kind" | "choiceCount"> {
  if (node.tagName === "textarea") return { kind: "long text" };
  if (node.tagName === "select") {
    const options = enabledOptions(node);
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

// Verified Midas bachelor-card templates only. Generic school/major/year fields are
// otherwise ambiguous. The posting, card, field index, label and control must agree.
const bachelorCards: Readonly<Record<string, string>> = {
  "5934d4a2-14d7-4056-a336-b470b60df581": "fcdd5f9a-cc55-43de-81da-ead2b56ce9e0",
  "bf57eb95-8942-47c7-aeb6-8ef2664a4308": "ec62d425-48cf-431d-a574-ca6d7f28eba4",
};

const bachelorYearLabel = /^bachelor[’']s graduation year(?: ?[✱*])?$/i;
const completedDegreeLabel = /^Highest Degree Completed(?: ?[✱*])?$/u;
const universityLabel = /^university(?: ?[✱*])?$/i;
const majorLabel = /^major(?: ?[✱*])?$/i;

function educationMapping(input: Element, label: string, source: URL, controls: readonly Element[], form: Element): EducationKey | null {
  if (input.tagName !== "select" || attr(input, "multiple") !== undefined) return null;
  const [, board, posting] = source.pathname.split("/");
  const card = Object.hasOwn(bachelorCards, posting) ? bachelorCards[posting] : undefined;
  if (board !== "getmidas" || !card) return null;
  const yearInput = controls.filter((node) => node.tagName === "select" &&
    attr(node, "name") === `cards[${card}][field4]`);
  if (yearInput.length !== 1) return null;
  const yearGroup = section(yearInput[0], form);
  if (!yearGroup || controls.filter((node) => section(node, form) === yearGroup).length !== 1) return null;
  const yearLabels = walk(yearGroup).filter(isElement).filter((node) => hasClass(node, "application-label"));
  if (yearLabels.length !== 1 || !/^bachelor[’']s graduation year$/i.test(cleanLabel(yearLabels[0])) ||
      !plainEducationPrompt(yearGroup, yearInput[0], bachelorYearLabel) ||
      explicitlyConditional(cleanLabel(yearLabels[0]), fieldScope(yearInput, yearGroup))) return null;
  const name = attr(input, "name"), key = label.toLowerCase();
  const inputGroup = section(input, form);
  if (!inputGroup) return null;
  if (name === `cards[${card}][field0]` && key === "university" && plainEducationPrompt(inputGroup, input, universityLabel)) return "bachelorUniversity";
  if (name === `cards[${card}][field2]` && key === "major" && plainEducationPrompt(inputGroup, input, majorLabel)) return "bachelorMajor";
  if (name === `cards[${card}][field4]` && /^bachelor[’']s graduation year$/.test(key)) return "bachelorGraduationYear";
  return null;
}

// cleanLabel intentionally drops small print. Eligibility or scope qualifiers
// must still block automatic reuse on education controls.
function plainEducationPrompt(group: Element, select: Element, expected: RegExp) {
  const segments: string[] = [];
  for (const node of walk(group)) {
    if (node.nodeName !== "#text" || !("value" in node)) continue;
    let parent = node.parentNode;
    while (parent && isElement(parent) && parent !== select && parent !== group) parent = parent.parentNode;
    if (parent === group) segments.push(node.value);
  }
  const prompt = segments.join(" ").replace(/\s+/gu, " ").trim();
  return expected.test(prompt) && ["aria-describedby", "aria-label", "aria-labelledby"].every((key) => attr(select, key) === undefined);
}

// A graduation-year prompt alone is ambiguous. Only a verified Midas year
// select with a distinct required completed-degree question can use a forecast.
// The completed-degree select itself is never assigned an answer.
function separateDegreeQuestion(year: Element, controls: readonly Element[], form: Element) {
  const name = attr(year, "name");
  if (!name || attr(year, "required") === undefined) return false;
  const degree = controls.filter((node) => attr(node, "name") === name.replace(/\[field4\]$/, "[field5]"));
  if (degree.length !== 1) return false;
  const field = degree[0], group = section(field, form);
  if (!group || controls.filter((node) => section(node, form) === group).length !== 1 ||
      field.tagName !== "select" || attr(field, "multiple") !== undefined ||
      attr(field, "required") === undefined || attr(field, "aria-required") === "false" ||
      attr(field, "readonly") !== undefined || !enabledOptions(field).length) return false;
  const labels = walk(group).filter(isElement).filter((node) => hasClass(node, "application-label"));
  return labels.length === 1 && cleanLabel(labels[0]) === "Highest Degree Completed" &&
    // A display-only label is insufficient evidence for the sibling field.
    // Do not let its small print or accessible name broaden the year mapping.
    plainEducationPrompt(group, field, completedDegreeLabel) &&
    !explicitlyConditional(cleanLabel(labels[0]), fieldScope(degree, group));
}

function mappingCandidate(input: Element, label: string, source: URL, controls: readonly Element[], form: Element): LeverMapping | null {
  if (attr(input, "readonly") !== undefined || attr(input, "aria-disabled") === "true") return null;
  if (input.tagName === "select") return educationMapping(input, label, source, controls, form);
  if (input.tagName !== "input") return null;
  const name = attr(input, "name"), qa = attr(input, "data-qa"), type = inputType(input);
  const key = label.toLowerCase();
  if (name === "name" && qa === "name-input" && type === "text" && key === "full name") return "fullName";
  if (name === "email" && qa === "email-input" && type === "email" && ["email", "email address"].includes(key)) return "email";
  if (name === "phone" && qa === "phone-input" && ["tel", "text"].includes(type) && ["phone", "phone number"].includes(key)) return "phone";
  if (name === "org" && qa === "org-input" && type === "text" && key === "current company" &&
      ["pattern", "minlength", "maxlength", "list"].every((attribute) => attr(input, attribute) === undefined)) return "currentEmployer";
  if (name === "urls[LinkedIn]" && ["url", "text"].includes(type) && key === "linkedin url") return "linkedinUrl";
  if (name === "urls[Portfolio]" && ["url", "text"].includes(type) && key === "portfolio url") return "portfolioUrl";
  return null;
}

// A literal trailing star can decorate a standard Lever input. It is
// not evidence of requiredness. Check the entire prompt (including small
// print) rather than trusting the cleaned, possibly truncated display label.
function plainMarkedInput(group: Element, input: Element, label: string) {
  if (["aria-label", "aria-labelledby", "aria-describedby", "aria-description", "aria-details", "form", "pattern",
    "minlength", "maxlength", "list", "multiple", "title", "placeholder"].some(key => attr(input, key) !== undefined)) return false;
  const text: string[] = [];
  for (const node of walk(group)) {
    if (isElement(node) && isHidden(node)) return false;
    if (node.nodeName === "#text" && "value" in node) text.push(node.value);
  }
  return text.join(" ").replace(/\s+/gu, " ").trim() === label;
}

function reviewedChoiceLabels(select: Element): string[] | undefined {
  const options = enabledOptions(select);
  if (!options.length || options.length > 300) return undefined;
  const labels = options.map((option) => {
    const label = attr(option, "label") ?? option.childNodes.map((node) => "value" in node ? node.value : "").join("");
    return label.length <= 160 && !/[<>\p{Cc}\p{Cf}]/u.test(label) ? label.trim() : null;
  });
  return labels.every((label): label is string => !!label) ? labels : undefined;
}

function explicitlyConditional(label: string, elements: readonly Element[]): boolean {
  return /\bif\s+(?:you\s+(?:select(?:ed)?|choose|chose)\s+)?(?:other|yes|no|applicable)\b/i.test(label)
    || elements.some((el) => ["data-condition", "data-show-if", "data-conditional", "data-depends-on"].some((key) => attr(el, key) !== undefined));
}

export function parseLeverApplicationForm(html: string, expectedUrl: string): LeverFormResult {
  if (!isCanonicalUrl(expectedUrl) || html.length > MAX_BYTES) return { status: "unverified" };
  try {
    const source = new URL(expectedUrl);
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
    const idCounts = new Map<string, number>();
    const labelsForId = new Map<string, Element[]>();
    for (const element of elements) {
      const id = attr(element, "id");
      if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
      const target = element.tagName === "label" && attr(element, "for");
      if (target) {
        const labels = labelsForId.get(target);
        if (labels) labels.push(element);
        else labelsForId.set(target, [element]);
      }
    }
    const questions: LeverFormQuestion[] = [];
    const candidateCounts = new Map<LeverMapping, number>();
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
        // The native label fallback improves manual review only. It never
        // grants the stronger, provider-specific permission to reuse a value.
        const nativeLabel = !labelNode && !altLabel && !consent && !grouped && inputs.length === 1 && group !== first
          ? nativeReviewLabel(first, group, idCounts, labelsForId) : undefined;
        const sourceLabel = labelNode ?? altLabel ?? nativeLabel;
        const label = sourceLabel ? cleanLabel(sourceLabel, Boolean(nativeLabel)) : "Unlabeled form field";
        const scope = fieldScope(bundle, group);
        const required = markers.length > 0 || scope.some((el) => hasClass(el, "required-field")) ||
          bundle.some((el) => attr(el, "required") !== undefined || attr(el, "aria-required") === "true");
        const conflict = required && bundle.some((el) => attr(el, "aria-required") === "false");
        const description: Pick<LeverFormQuestion, "kind" | "choiceCount"> = grouped
          ? { kind: radioSet ? "single choice" : "multiple choice", choiceCount: bundle.length }
          : shape(first);
        const known = (Boolean(sourceLabel) && label.length > 0 && !conflict &&
          (inputs.length === 1 || grouped) && description.kind !== "other" &&
          !explicitlyConditional(label, nativeLabel ? groupNodes : scope));
        // A conditional or conflicting control won't receive a suggestion,
        // but it still makes an otherwise identical copy target ambiguous.
        const fieldLabel = first.tagName === "input" ? label.replace(/ ?[✱*]$/u, "") : label;
        const candidate = !grouped && !consent && !nativeLabel ? mappingCandidate(first, fieldLabel, source, controls, form) : null;
        if (candidate) candidateCounts.set(candidate, 1 + (candidateCounts.get(candidate) ?? 0));
        const provisionalMapping = known && candidate &&
          (fieldLabel === label || (required && plainMarkedInput(group, first, label))) ? candidate : null;
        const choiceLabels = provisionalMapping && description.kind === "single choice" ? reviewedChoiceLabels(first) : undefined;
        const mapping = description.kind === "single choice" && !choiceLabels ? null : provisionalMapping;
        const acceptsExpected = mapping === "bachelorGraduationYear" && choiceLabels &&
          plainEducationPrompt(group, first, bachelorYearLabel) && separateDegreeQuestion(first, controls, form) &&
          enabledOptions(first).every((option, i) => (attr(option, "value") ?? choiceLabels[i]) === choiceLabels[i]);
        questions.push({
          id: "lever-" + (questions.length + 1), label: label || "Unlabeled form field", ...description,
          requiredness: !known ? "unverified" : required ? "required" : "optional", mapping,
          ...(choiceLabels ? { choiceLabels } : {}),
          ...(acceptsExpected ? { acceptsExpectedBachelorYear: true as const } : {}),
        });
      }
    }
    if (questions.length > MAX_FIELDS) return { status: "unverified" };
    // Duplicate fields are ambiguous; no copy suggestion on either entry.
    return { status: "ready", url: expectedUrl, questions: questions.map((q) =>
      q.mapping && candidateCounts.get(q.mapping) !== 1 ? { ...q, mapping: null } : q) };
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
