import { foldText } from "../jobs/search-text";

type Point = { year: number; month: number | null };

const months: Record<string, number> = Object.fromEntries([
  ["january", "jan", "ocak", "oca"], ["february", "feb", "subat", "sub"], ["march", "mar", "mart"], ["april", "apr", "nisan", "nis"], ["may", "mayis"], ["june", "jun", "haziran", "haz"],
  ["july", "jul", "temmuz", "tem"], ["august", "aug", "agustos", "agu"], ["september", "sep", "sept", "eylul", "eyl"], ["october", "oct", "ekim", "eki"], ["november", "nov", "kasim", "kas"], ["december", "dec", "aralik", "ara"],
].flatMap((names, index) => names.map((name) => [name, index + 1])));
const english = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const name = Object.keys(months).sort((a, b) => b.length - a.length).join("|");
const date = String.raw`(?:(?:\d{1,2} )?(${name})\.? |(0?[1-9]|1[0-2])[./])?((?:19|20)\d{2})(?!\d)`;
const now = "present|current|now|today|ongoing|gunumuz|halen|bugun|devam ediyor|devam";
const range = new RegExp(String.raw`(?<![\d./])${date} ?(?:-|to|until|ile) ?(?:${date}|(${now}))(?![\w])`, "g");
/** "since 2024", "2024'ten beri", "2024 yilindan bu yana". */
const open = new RegExp(String.raw`(?:\bsince (?:the )?${date})|(?:(?<![\d./])${date}(?: ?' ?[a-z]+| yilindan| ?[dt][ae]n)? (?:beri|bu yana|itibaren))`, "g");

/** Keeps the marks that a date needs, which foldText drops. */
const fold = (text: string) => text.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u2018\u2019\u02bc]/g, "'")
  .split(/([-./'])/).map((part) => /^[-./']$/.test(part) ? part : (/^\s/.test(part) ? " " : "") + foldText(part) + (/\s$/.test(part) ? " " : "")).join("").replace(/\s+/g, " ");

const point = (word?: string, number?: string, year?: string): Point | null =>
  year ? { year: Number(year), month: word ? months[word] ?? null : number ? Number(number) : null } : null;
const say = ({ year, month }: Point) => month ? `${english[month - 1]} ${year}` : String(year);
const plural = (value: number, unit: string) => `${value} ${unit}${value === 1 ? "" : "s"}`;
const length = (count: number) => [Math.floor(count / 12) && plural(Math.floor(count / 12), "year"), count % 12 && plural(count % 12, "month")].filter(Boolean).join(" ") || "less than a month";

function between(start: Point, end: Point, ongoing: boolean): string | null {
  const soFar = ongoing ? " so far" : "";
  if (start.month && end.month) {
    const count = (end.year - start.year) * 12 + end.month - start.month;
    return count < 0 ? null : length(count) + soFar;
  }
  // Without a month the true length lies anywhere between the two extremes.
  const least = Math.max(0, (end.year - start.year) * 12 + (end.month ?? 1) - (start.month ?? 12));
  const most = (end.year - start.year) * 12 + (end.month ?? 12) - (start.month ?? 1);
  if (most < 0) return null;
  const [from, to] = [Math.floor(least / 12), Math.ceil(most / 12)];
  return (from ? `${from} to ${plural(to, "year")}` : `at most ${plural(Math.max(to, 1), "year")}`) + soFar + " (the months are not known)";
}

/**
 * How long each dated period in a fact lasted. A model gets this sum wrong, so
 * it is done here. Text without a clear start gives nothing rather than a guess.
 */
export function durationsIn(text: string, today = new Date()): { period: string; length: string }[] {
  const folded = fold(text);
  const current: Point = { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 };
  const found: { at: number; period: string; length: string }[] = [];
  const add = (at: number, start: Point | null, end: Point | null) => {
    const value = start && between(start, end ?? current, !end);
    if (!start || !value || start.year > current.year || (end && between(end, current, false) === null)) return;
    found.push({ at, period: end ? `${say(start)} to ${say(end)}` : `since ${say(start)}`, length: value });
  };
  for (const match of folded.matchAll(range)) add(match.index, point(match[1], match[2], match[3]), match[7] ? null : point(match[4], match[5], match[6]));
  const rest = folded.replace(range, (match) => " ".repeat(match.length));
  for (const match of rest.matchAll(open)) add(match.index, point(match[1], match[2], match[3]) ?? point(match[4], match[5], match[6]), null);
  return found.sort((a, b) => a.at - b.at).map(({ period, length: value }) => ({ period, length: value }));
}
