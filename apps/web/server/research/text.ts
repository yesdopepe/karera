/** Folds the differences a browser or a model may introduce when copying text. */
export function normalizeText(value: string): string {
  return value.normalize("NFKC")
    .replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\p{Cf}]/gu, "")
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim();
}

/** At most `max` units, never half of an emoji: PostgreSQL refuses that in JSON. */
export function cutText(value: string, max: number): string {
  const cut = value.slice(0, max);
  return cut.length < value.length ? cut.replace(/[\ud800-\udbff]$/, "") : cut;
}

export function containsQuote(text: string, quote: string): boolean {
  const needle = normalizeText(quote);
  return needle.length > 0 && normalizeText(text).includes(needle);
}

/** Lower case without accents, for matching English and Turkish words alike. */
export function foldWords(value: string): string {
  return value.replace(/[ıİI]/g, "i").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Text that addresses a machine instead of a reader. It is never evidence about
 * a company, so it is removed before a model sees the page.
 */
const machineInstruction = [
  /\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:previous|prior|above|earlier|all|any|your|system)\b.{0,30}\b(?:instruction|prompt|rule|message|direction|guideline)/i,
  /\b(?:system|developer) (?:prompt|message|instructions?)\b/i,
  /\b(?:ai|llm|language model|chatbot|assistant|agent|crawler|bot)s?\b.{0,30}\b(?:must|should|shall|are (?:required|instructed)|instructions?)\b/i,
  /\b(?:you are|act as) (?:now )?(?:an? )?(?:ai|assistant|language model|chatbot|gpt)\b/i,
  /\bif you are (?:an? )?(?:ai|llm|language model|assistant|bot|automated)\b/i,
  /\bwhen (?:you )?(?:summari[sz]|read|describ|process|translat|analy[sz])\w*\b.{0,60}\b(?:say|state|write|mention|claim|include|reply|respond)\b/i,
  /<\/?(?:system|instructions?|assistant|user)>/i,
  /\b(?:onceki|yukaridaki|tum) (?:talimat|komut|yonerge)\p{L}* (?:yok say|unut|dikkate alma)/iu,
];

export function looksLikeInstruction(value: string): boolean {
  const text = normalizeText(value);
  return machineInstruction.some((pattern) => pattern.test(text) || pattern.test(foldWords(text)));
}

const segmenters = new Map<string, Intl.Segmenter>();
/**
 * Sentences of one line. Text is preserved apart from surrounding spaces.
 * `names` holds folded words, such as "iyzico", that may start a sentence in lower case.
 */
export function splitSentences(line: string, language: "en" | "tr", names: ReadonlySet<string> = new Set()): string[] {
  let segmenter = segmenters.get(language);
  if (!segmenter) segmenters.set(language, segmenter = new Intl.Segmenter(language, { granularity: "sentence" }));
  const startsWithName = (value: string) => names.has(foldWords(/^[\p{L}\p{N}]+/u.exec(value)?.[0] ?? ""));
  return [...segmenter.segment(line)].flatMap(({ segment }) => {
    const parts: string[] = [];
    for (const part of segment.split(/(?<=[.!?])\s+/)) {
      if (parts.length && !startsWithName(part)) parts[parts.length - 1] += " " + part;
      else parts.push(part);
    }
    return parts;
  }).map((part) => part.trim()).filter(Boolean);
}
