/** Folds case and accents, including Turkish dotted and dotless i, for matching. */
export function foldText(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ").replace(/\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
}

const synonyms: Record<string, string[]> = {
  turkey: ["turkiye"], turkiye: ["turkey"], muhendis: ["engineer"], muhendisi: ["engineer"], veri: ["data"],
  yazilim: ["software"], uzaktan: ["remote"], stajyer: ["intern"],
};

/** Every group must match. Terms inside a group are alternatives. */
export function searchTerms(query: string): string[][] {
  return foldText(query.slice(0, 100)).split(" ").filter(Boolean).slice(0, 8)
    .map((term) => [term, ...(Object.hasOwn(synonyms, term) ? synonyms[term]! : [])]);
}
