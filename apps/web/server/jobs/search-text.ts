import type { Dimension, DimensionValue } from "./vocabulary";

/** Folds case and accents, including Turkish dotted and dotless i, for matching. */
export function foldText(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ").replace(/\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
}

const synonyms: Record<string, string[]> = {
  turkey: ["turkiye"], turkiye: ["turkey"], muhendis: ["engineer"], muhendisi: ["engineer"], muhendisligi: ["engineer"], veri: ["data"],
  yazilim: ["software"], uzaktan: ["remote"], evden: ["remote"], stajyer: ["intern"], gelistirici: ["developer", "engineer"], gelistiricisi: ["developer", "engineer"],
  developer: ["engineer"], engineer: ["developer"], engineering: ["engineer"], avrupa: ["europe"], hibrit: ["hybrid"], kidemli: ["senior"],
};

/** Words that say "a job" or join others. No posting has to contain them. */
const filler = new Set(["job", "jobs", "role", "roles", "position", "positions", "opening", "openings", "vacancy", "vacancies", "in", "at", "for", "the", "a", "an", "and", "with", "of",
  "is", "isi", "isler", "isleri", "ilan", "ilani", "ilanlar", "ilanlari", "pozisyon", "pozisyonu", "pozisyonlari", "ve", "icin", "ile", "bir"]);

/** Words for a fact about the job. "Remote in Europe" is often known from the posting's text and stands nowhere in its title or place. */
const factWords: Record<string, Partial<{ [D in Dimension]: DimensionValue<D> }>> = {
  remote: { work_mode: "remote", location_market: "global_remote" }, hybrid: { work_mode: "hybrid" }, onsite: { work_mode: "on_site" },
  europe: { location_market: "europe" }, emea: { location_market: "europe" }, eu: { location_market: "europe" },
  turkiye: { location_market: "turkiye" }, apac: { location_market: "asia_pacific" },
  senior: { seniority: "senior" }, junior: { seniority: "entry" }, intern: { seniority: "intern" }, internship: { seniority: "intern" },
};

/** One word of a search: any of `words` in the title, company or place, or any of `facts`, makes a job match. */
export type SearchTerm = { typed: string; words: string[]; facts: [Dimension, string][] };

/** "Avrupa'da" is Avrupa with an ending. */
const ending = /['’](?:[dt][ae](?:n|ki)?|n?[ıiuü]n|y?[aeıiuü]|s)(?!\p{L})/giu;

/** Every term must match. */
export function searchTerms(query: string): SearchTerm[] {
  return foldText(query.slice(0, 100).replace(ending, " ")).split(" ").filter((word) => word && !filler.has(word)).slice(0, 8).map((typed) => {
    const words = [typed, ...(Object.hasOwn(synonyms, typed) ? synonyms[typed]! : [])];
    const facts = words.flatMap((word) => Object.hasOwn(factWords, word) ? Object.entries(factWords[word]!) as [Dimension, string][] : []);
    // Words match from their start, so without the plural "engineers" also finds "Engineer".
    return { typed, facts, words: [...new Set(words.map((word) => word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word))] };
  });
}
