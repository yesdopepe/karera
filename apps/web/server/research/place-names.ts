import { foldWords } from "./text";

/** Countries, plus the UN codes of Europe, Asia, Africa and the Americas. */
function* regionCodes() {
  yield* ["150", "142", "002", "019"];
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const first of letters) for (const second of letters) yield first + second;
}

let names: Map<string, Set<string>> | undefined;

/** The same country or continent in English and Turkish: "avrupa" gives "europe". Folded words. */
export function sameRegion(word: string): ReadonlySet<string> {
  if (!names) {
    names = new Map();
    const languages = ["en", "tr"].map((language) => new Intl.DisplayNames(language, { type: "region", fallback: "none" }));
    for (const code of regionCodes()) {
      const spellings = new Set(languages.flatMap((language) => language.of(code) ?? []).map(foldWords));
      if (code === "TR") spellings.add("turkey").add("turkiye");
      // Names of several words would match on one shared word such as "united".
      if ([...spellings].some((name) => /[^\p{L}]/u.test(name))) continue;
      for (const name of spellings) names.set(name, spellings);
    }
  }
  return names.get(word) ?? new Set([word]);
}
