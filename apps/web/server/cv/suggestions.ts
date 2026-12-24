import { hasContactDetails } from "../../app/account/cv/shareable-text";
import { cvFactKinds, maxFactLength, type CvFactInput } from "../research/fact-rules";
import { foldWords, normalizeText } from "../research/text";
import { monthBefore, presentWord } from "./dates";
import type { VerifiedRecords } from "./extract";
import type { CandidateMemoryRecord } from "./proposal";

export const maxSuggestions = 15;

/** The date in the CV's own words and language. A quote can hold both ends of "Jun 2023 – Sep 2023". */
const asWritten = (quote: string, year: string, which: "first" | "last") =>
  [...quote.matchAll(new RegExp(`(?<![\\p{L}\\d])${monthBefore}${year}(?!\\d)`, "giu"))].at(which === "first" ? 0 : -1)?.[0] ?? year;

function period({ start, end }: Pick<Extract<CandidateMemoryRecord, { kind: "experience" }>, "start" | "end">): string {
  const from = start && asWritten(normalizeText(start.evidence.quote), start.value.slice(0, 4), "first");
  // An end in the future has not happened, whatever the model made of it.
  const over = end && (end.value === "present" || Number(end.value.slice(0, 4)) <= new Date().getFullYear()) ? end : undefined;
  const to = over && (over.value === "present" ? presentWord.exec(over.evidence.quote)?.[0] : asWritten(normalizeText(over.evidence.quote), over.value.slice(0, 4), "last"));
  if (!from) return to && over?.value !== "present" ? ` (${to})` : "";
  return to === from ? ` (${from})` : ` (${from} – ${to ?? ""}`.trimEnd() + ")";
}

/** The passages of the CV a fact comes from, without repeats. */
function passages(quotes: (string | undefined)[]): string {
  const all = [...new Set(quotes.flatMap((quote) => quote ? [oneLine(quote)] : []))];
  return all.filter((quote) => !all.some((other) => other !== quote && other.includes(quote))).join(" … ").slice(0, 900);
}

const oneLine = (quote: string) => quote.replace(/\s+/g, " ").trim();
const statement = (quote: string) => oneLine(quote).replace(/^[-•·*▪◦‣\s]+/u, "");
const fits = (text: string) => text.length <= maxFactLength;

/** "Tools: Docker, Git" gives the skills, also when the model took the name of the group for the skill. */
function skillsIn(value: string, quote: string): string {
  const listed = /^[^:,]{2,60}:\s*(.+)$/u.exec(oneLine(quote))?.[1];
  return listed && !value.includes(",") ? listed.replace(/[.;]$/, "") : value;
}

/** The title of a section is not a skill. */
const heading = /^(?:(?:technical|core|key|soft|other|teknik|temel|diger) )?(?:skills?|languages?|tools?|technologies|competenc(?:e|ies)|beceri(?:ler)?|yetenek(?:ler)?|yetkinlik(?:ler)?|(?:yabanci )?dil(?:ler)?|arac(?:lar)?|teknolojiler)$/;

const turkishDegree = /lisans|doktora/iu;

/** One short line for each fact, made only of words that were checked against the CV. */
function factsOf(record: CandidateMemoryRecord): { base: CvFactInput; more: CvFactInput[] } {
  switch (record.kind) {
    case "experience": {
      const { employer, role, start, end, highlights = [] } = record;
      return {
        base: {
          kind: "experience", text: `${role.value}, ${employer.value}${period(record)}`,
          quote: passages([role.evidence.quote, employer.evidence.quote, start?.evidence.quote, end?.evidence.quote]),
          ...(end?.value === "present" ? { currentRole: role.value } : {}),
        },
        more: highlights.map(({ quote }) => {
          const text = `${employer.value}: ${statement(quote)}`;
          return { kind: "experience", text: fits(text) ? text : statement(quote), quote: oneLine(quote) };
        }),
      };
    }
    case "project": {
      const { name, role, highlights = [] } = record;
      let text = name.value + period(record);
      const used: string[] = [];
      for (const { quote } of highlights) {
        const next = `${text}${used.length ? " " : ": "}${statement(quote)}`;
        if (!fits(next)) continue;
        // Bullets often have no full stop.
        text = /[.!?]$/.test(next) ? next : next + ".";
        used.push(quote);
      }
      return { base: { kind: "project", text, quote: passages([name.evidence.quote, role?.evidence.quote, ...used]) }, more: [] };
    }
    case "skill": return { base: { kind: "skill", text: skillsIn(record.name.value, record.name.evidence.quote), quote: passages([record.name.evidence.quote]) }, more: [] };
    case "education": {
      const { qualification, field, institution, start, end } = record;
      // "BSc Computer Engineering", but "Bilgisayar Mühendisliği (Lisans)".
      const degree = !field ? qualification.value : turkishDegree.test(qualification.value) ? `${field.value} (${qualification.value})` : `${qualification.value} ${field.value}`;
      return {
        base: {
          kind: "education", text: `${degree}, ${institution.value}${period(record)}`,
          quote: passages([qualification.evidence.quote, field?.evidence.quote, institution.evidence.quote, start?.evidence.quote, end?.evidence.quote]),
        },
        more: [],
      };
    }
  }
}

/** The checklist: every job, project, degree and group of skills first, then what was done there while there is room. */
export function suggestedFacts(records: VerifiedRecords): CvFactInput[] {
  const parts = records.map(({ fact }) => factsOf(fact));
  const usable = ({ kind, text }: CvFactInput) => fits(text) && !hasContactDetails(text) && !(kind === "skill" && heading.test(foldWords(text)));
  const chosen = new Set(parts.map(({ base }) => base).filter(usable).slice(0, maxSuggestions));
  for (let turn = 0; turn < 4; turn++) for (const { base, more } of parts) {
    const next = more[turn];
    if (next && chosen.has(base) && usable(next) && chosen.size < maxSuggestions) chosen.add(next);
  }
  const ordered = parts.flatMap(({ base, more }) => [base, ...more]).filter((fact) => chosen.has(fact));
  return cvFactKinds.flatMap((kind) => ordered.filter((fact) => fact.kind === kind));
}
