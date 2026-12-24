import type { ApprovedApplicationContact } from "../../app/account/application-preview/profile/contact-schema";
import type { ApprovedCvFacts } from "../../app/account/application-preview/profile/cv/facts";
import { checkAnswer, isEmpty, type AnswerValue, type FormField } from "./form";
import { normalizeText, questionTopic } from "./questions";

export type AnswerSource =
  | { kind: "profile"; label: string }
  | { kind: "saved" }
  | { kind: "draft"; quotes: { label: string; quote: string }[] }
  /** Already chosen when the form opened. */
  | { kind: "form" }
  | { kind: "person" };
/** An empty value from the person means "leave this blank". */
export type PreparedAnswer = { value: AnswerValue; source: AnswerSource };
export type AnswerMap = Record<string, PreparedAnswer>;

export type Contact = ApprovedApplicationContact["contact"];
export type ApprovedFacts = { contact: Contact | null; work: ApprovedCvFacts["facts"] | null };
export type SavedAnswer = { questionKey: string; answer: AnswerValue };

const countryNames = [
  ["turkey", "turkiye"],
  ["united states", "united states of america", "us", "u s", "usa", "u s a"],
  ["united kingdom", "uk", "u k", "great britain", "united kingdom of great britain and northern ireland"],
  ["united arab emirates", "uae", "u a e"],
  ["netherlands", "the netherlands"], ["czechia", "czech republic"], ["south korea", "korea republic of", "republic of korea"],
];
export function countryKey(value: string): string {
  const key = normalizeText(value);
  return countryNames.find((names) => names.includes(key))?.[0] ?? key;
}

/** The one option that means the same thing. Two matches are as unusable as none. */
function matchOption(options: readonly string[], value: string, key: (text: string) => string = normalizeText): string | null {
  const wanted = key(value);
  const found = options.filter((option) => key(option) === wanted);
  return wanted && found.length === 1 ? found[0]! : null;
}

/** "Turkey +90" for +90 555 …, when the dial code points at one country only. */
function dialCountry(options: readonly string[], phone: string, residence: string | undefined): string | null {
  if (!phone.trim().startsWith("+")) return null;
  const digits = phone.replace(/\D/g, "");
  const parsed = options.flatMap((option) => {
    const match = /^(.*?)\s*\(?\+(\d{1,4})\)?$/.exec(option);
    return match ? [{ option, name: match[1]!, code: match[2]! }] : [];
  }).filter(({ code }) => digits.startsWith(code));
  const longest = Math.max(0, ...parsed.map(({ code }) => code.length));
  const best = parsed.filter(({ code }) => code.length === longest);
  if (best.length === 1) return best[0]!.option;
  const home = best.filter(({ name }) => residence && countryKey(name) === countryKey(residence));
  return home.length === 1 ? home[0]!.option : null;
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
/** Every country name we can recognise, in the same form as countryKey. */
const knownCountries = new Set<string>();
for (let first = 65; first <= 90; first++) for (let second = 65; second <= 90; second++) {
  const code = String.fromCharCode(first, second);
  const name = regionNames.of(code);
  if (name && name !== code) knownCountries.add(countryKey(name));
}
const livingIn = /^(?:are you|do you) (?:currently |presently )?(?:based|located|live|living|reside|residing) in (.+)$/;

/** "Are you based in Canada or the UK?" follows from the approved country, when every place named is a country. */
function livesThere(label: string, residence: string | undefined): "Yes" | "No" | null {
  const places = livingIn.exec(normalizeText(label.replace(/[,/]/g, " or ")))?.[1]?.replace(/^either /, "").split(/ or /)
    .map((name) => countryKey(name.replace(/^the /, "").trim())).filter(Boolean);
  const home = residence ? countryKey(residence) : "";
  if (!places?.length || !knownCountries.has(home) || !places.every((name) => knownCountries.has(name))) return null;
  return places.includes(home) ? "Yes" : "No";
}

type Fact = { label: string; value: string | null | undefined; as?: "country" | "dial" | "bachelor" };

// Whole questions only. A partial match such as "city you want to work in" must stay with the person.
const place = "(?:are you|do you) (?:currently |presently )?(?:based|located|live|living|reside|residing)(?: in)?";
const rules: [RegExp, (facts: ApprovedFacts) => Fact][] = [
  [/^(?:legal |your )*(?:first|given) name$/, ({ contact }) => ({ label: "First name", value: contact?.firstName })],
  [/^(?:legal |your )*(?:last|family) name$|^surname$/, ({ contact }) => ({ label: "Last name", value: contact?.lastName })],
  [/^(?:your )?(?:full |legal |full legal )?name(?: first last)?$/, ({ contact }) => ({ label: "Name", value: contact?.firstName && contact.lastName ? `${contact.firstName} ${contact.lastName}` : null })],
  [/^(?:your )?preferred (?:first )?name$|^what is your preferred name$/, ({ contact }) => ({ label: "Preferred name", value: contact?.preferredName })],
  [/^(?:your )?e ?mail(?: address)?$/, ({ contact }) => ({ label: "Email", value: contact?.email })],
  [/^(?:your )?(?:mobile |cell )?(?:phone|telephone)(?: number)?$/, ({ contact }) => ({ label: "Phone", value: contact?.phone })],
  [/^(?:your |link to your )?linked ?in(?: (?:profile|url|link|page|account|profile url|profile link|public profile))*$/, ({ contact }) => ({ label: "LinkedIn", value: contact?.linkedinUrl })],
  [/^(?:your |link to your )?git ?hub(?: (?:profile|url|link|page|account|profile url|profile link|username))*$/, ({ contact }) => ({ label: "GitHub", value: contact?.githubUrl })],
  [/^(?:your |personal |link to your |other )?(?:portfolio|website)(?: (?:url|link|website|or portfolio|or website|site|or personal website))*$/, ({ contact }) => ({ label: "Portfolio", value: contact?.portfolioUrl })],
  [new RegExp(`^(?:your |current )*country(?: of residence)?$|^(?:which|what|in which|in what) country ${place}$|^(?:what is )?(?:your )?(?:current )?country(?: of residence)?$`), ({ contact }) => ({ label: "Country", value: contact?.residenceCountry, as: "country" })],
  [new RegExp(`^(?:your |current )*(?:city|location|location city|city of residence)$|^(?:which|what|in which|in what) city ${place}$|^where ${place}$`), ({ contact }) => ({ label: "City", value: contact?.city })],
  [/^(?:your )?(?:earliest|desired|preferred|available|possible|earliest available|earliest possible)? ?start date$|^when (?:can|could|are|would) you (?:be )?(?:available |able )?(?:to )?start(?: work\w*| a new role| with us)?$|^what is your (?:earliest|earliest possible|earliest available) start date$/, ({ contact }) => ({ label: "Earliest start date", value: contact?.earliestStartDate })],
  [/^(?:your )?(?:current|present|current or most recent|current or previous|most recent)?(?: company| employer)(?: name)?$|^(?:company|employer)$/, ({ contact }) => ({ label: "Current employer", value: contact?.currentEmployer })],
  [/^(?:your )?(?:current|present|current or most recent|current or previous|most recent) (?:job )?(?:title|role|position)$/, ({ work }) => ({ label: "Role or title", value: work?.role })],
  [/^(?:your )?(?:university|school|college|university name|school name|educational institution)$|^(?:which|what) (?:school|university|college|university or college) (?:do|did|are) you (?:attend|attending|graduate from)$/, ({ contact }) => ({ label: "University", value: contact?.bachelorUniversity })],
  [/^(?:your )?(?:major|discipline|field of study|area of study|department)$|^what is your major$/, ({ contact }) => ({ label: "Major", value: contact?.bachelorMajor })],
  [/^(?:your )?(?:(?:bachelor s )?graduation year|year of graduation|end date year)$/, ({ contact }) => ({ label: "Graduation year", value: contact?.bachelorGraduationYear })],
];

function profileFact(field: FormField, facts: ApprovedFacts): Fact | null {
  const { contact } = facts;
  // Controls the providers name themselves.
  if (field.key === "country" && field.options?.some((option) => /\+\d+\)?$/.test(option))) {
    return { label: "Phone", value: contact?.phone, as: "dial" };
  }
  if (field.key === "org") return { label: "Current employer", value: contact?.currentEmployer };
  if (field.key === "candidate-location" || field.key === "location") return { label: "City", value: contact?.city };
  if (/^urls\[(?:Other|Portfolio)\b/i.test(field.key)) return { label: "Portfolio", value: contact?.portfolioUrl };
  if (field.section === "education" && /^degree--/.test(field.key)) {
    // The approved education facts are only ever about a completed bachelor's degree.
    return { label: "Completed bachelor's degree", value: contact?.bachelorUniversity && contact.bachelorGraduationYear ? "bachelor" : null, as: "bachelor" };
  }
  const lives = field.options && livesThere(field.label, contact?.residenceCountry);
  if (lives) return { label: "Country", value: lives };
  const label = normalizeText(field.label.replace(/\((?:[^)]*)\)\s*$/, "")) || normalizeText(field.label);
  return rules.find(([pattern]) => pattern.test(label))?.[1](facts) ?? null;
}

export function profileAnswer(field: FormField, facts: ApprovedFacts): PreparedAnswer | null {
  const fact = profileFact(field, facts);
  if (!fact?.value) return null;
  let value: string | null = fact.value;
  if (fact.as === "bachelor") {
    if (field.kind !== "lookup") value = field.options?.find((option) => /^bachelor s degree$/.test(normalizeText(option))) ?? null;
    else value = "Bachelor's Degree";
  } else if (field.options) {
    if (field.kind !== "select" && field.kind !== "radio") return null;
    value = fact.as === "dial" ? dialCountry(field.options, value, facts.contact?.residenceCountry)
      : matchOption(field.options, value, fact.as === "country" ? countryKey : normalizeText);
  } else if (fact.as === "dial") return null;
  if (!value || checkAnswer(field, value)) return null;
  return { value, source: { kind: "profile", label: fact.label } };
}

/** A saved answer still has to be one of the choices on this form. */
export function savedAnswerFor(field: FormField, saved: readonly SavedAnswer[]): AnswerValue | null {
  const key = normalizeText(field.label);
  const match = saved.find((item) => item.questionKey === key);
  if (!match || isEmpty(match.answer)) return null;
  const list = field.kind === "multiselect" || field.kind === "checkboxes";
  const wanted = Array.isArray(match.answer) ? match.answer : [match.answer];
  if (!list && wanted.length !== 1) return null;
  const values = field.options ? wanted.map((item) => matchOption(field.options!, item)) : wanted;
  if (values.some((item) => item === null)) return null;
  const answer = list ? values as string[] : values[0]!;
  return checkAnswer(field, answer) ? null : answer;
}

/**
 * Fills what is already approved. Earlier choices by the person come first and
 * are kept while they still fit the form. Nothing here guesses.
 */
export function resolveAnswers(input: {
  fields: readonly FormField[]; facts: ApprovedFacts; saved: readonly SavedAnswer[]; previous: AnswerMap;
  /** The questions those earlier answers were given to. */
  previousFields: readonly FormField[];
}): AnswerMap {
  const answers: AnswerMap = {};
  for (const field of input.fields) {
    if (field.kind === "file" || field.kind === "unknown") continue;
    // Providers reuse ids by position, so an edited form can put another question under the same id.
    const sameQuestion = input.previousFields.some(({ key, label }) => key === field.key && label === field.label);
    const earlier = sameQuestion && Object.hasOwn(input.previous, field.key) ? input.previous[field.key]! : null;
    if (earlier && (earlier.source.kind === "person" || earlier.source.kind === "draft")
      && (isEmpty(earlier.value) || !checkAnswer(field, earlier.value))) {
      answers[field.key] = earlier;
      continue;
    }
    if (questionTopic(field) !== "general") continue;
    const profile = profileAnswer(field, input.facts);
    if (profile) { answers[field.key] = profile; continue; }
    const saved = savedAnswerFor(field, input.saved);
    if (saved) answers[field.key] = { value: saved, source: { kind: "saved" } };
  }
  return answers;
}

export const answered = (field: FormField, answers: AnswerMap): boolean =>
  Object.hasOwn(answers, field.key) && !isEmpty(answers[field.key]!.value);

/** Required questions the person still has to answer. The CV is checked separately. */
export function missingAnswers(fields: readonly FormField[], answers: AnswerMap): FormField[] {
  return fields.filter((field) => field.required && field.kind !== "file" && field.kind !== "unknown" && !answered(field, answers));
}
