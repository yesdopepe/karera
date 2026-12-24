import { foldWords } from "@/server/research/text";

import { isDateLine } from "../onboarding/pdf-lines";

/** Fits a normal two page CV about twice. */
export const shareableCharacters = 16_000;

export type Removed = "name" | "email" | "phone" | "link" | "address" | "personal";
export type ShareableText = { text: string; removed: Removed[]; /** The CV is longer than one reading. */ cut: boolean };

const email = /[^\s<>()|,;:]+\s?(?:@|\(at\)|\[at\])\s?[^\s<>()|,;:]+\.[^\s<>()|,;:]+/giu;
// "Node.js/Express" and "ASP.NET/C#" are skills, so an address without https needs a known ending in small letters.
const link = /(?:https?:\/\/|www\.)[^\s<>()|]+|(?<![\p{L}\p{N}.@])(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|me|app|co|ai|edu|gov|info|page|site|tech|xyz|tr|de|uk|eu|nl|fr)\/[^\s<>()|,]*/gu;
const bareDomain = /(?<![\p{L}\p{N}.@])(?:[a-z0-9-]+\.)+(?:com|org|net|dev|me|app|info|page|site|tech|xyz|com\.tr|de|uk|eu)(?![\p{L}\p{N}/])/gu;
const digitRun = /(?<![\p{L}\p{N}])(?:\+|\()?\d[\d ().\-\u2010-\u2015/]{6,}\d(?![\p{L}\p{N}])/gu;
const phoneLabel = /\b(?:tel|telefon|phone|mobile|mobil|gsm|cep|cell|whatsapp)\b/i;
const dates = /(?<!\d)(?:\d{1,2}[./-]){0,2}(?:19|20)\d{2}(?!\d)/g;
const personalLabel = /^(?:date of birth|birth ?date|place of birth|dogum (?:tarihi|yeri)|marital status|medeni (?:hal|durum)\p{L}*|nationality|uyruk|uyrugu|gender|cinsiyet|t\.?c\.?(?: kimlik)?(?: no| numarasi)?|national id|passport(?: no)?|askerlik(?: durumu)?|military (?:service|status)|driving licen[cs]e|surucu belgesi|religion|din)\s*:/u;
const addressLabel = /^(?:address|home address|adres|ev adresi|ikametgah|anschrift)\s*:/u;
const turkishStreet = /(?<!\p{L})(?:mah|mahalle|mahallesi|cad|cadde|caddesi|sok|sk|sokak|sokagi|apt|apartmani|blv|bulvari|bulv|sitesi|daire|kat|no)(?:[.:]|(?!\p{L}))/gu;
const street = /(?<!\p{L})\d{1,5}[a-z]?,?\s+(?:[\p{L}.'-]+\s+){0,3}(?:street|st|road|rd|avenue|ave|lane|drive|boulevard|blvd|court|square)(?!\p{L})|\p{L}+(?:stra(?:ss|ß)e|str\.)\s*\d+/u;
const postcode = /(?<!\d)\d{5}(?!\d)/;
const titleLine = /^(?:curriculum vitae|cv|resume|ozgecmis|lebenslauf)$/;
const contactLabel = /(?:e-?mail|e-?posta|mail|phone|telephone|telefon|tel|mobile|mobil|gsm|cep|cell|whatsapp|address|adres|website|web|web sitesi|portfolio|portfolyo|linkedin|github|gitlab|medium|twitter|x|url|blog|iletisim|contact)/;
const onlyLabels = new RegExp(`^(?:${contactLabel.source}|[\\s:|·•,;/()\\-–—])+$`);
const notAName = /\b(?:engineer|developer|designer|manager|analyst|student|intern|scientist|architect|consultant|specialist|assistant|director|lead|teacher|nurse|accountant|summary|profile|experience|education|skills|projects|contact|about|muhendis\p{L}*|gelistirici\p{L}*|tasarimci\p{L}*|uzman\p{L}*|analist\p{L}*|ogrenci\p{L}*|stajyer\p{L}*|yonetici\p{L}*|asistan\p{L}*|ogretmen\p{L}*|deneyim\p{L}*|egitim\p{L}*|beceri\p{L}*|hakkimda|ozet|iletisim|universit\p{L}*|bilim\p{L}*|veri|yazilim|software|data|product|senior|junior|computer|bilgisayar|full|web|cloud)\b/u;

/** Two to four capitalised words and nothing else, as at the top of a CV. */
export function personNameIn(line: string): string | null {
  const first = line.split(/\s*[|·•,\t]\s*|\s+[-–—]\s+/)[0]?.trim() ?? "";
  const words = first.split(/\s+/);
  if (words.length < 2 || words.length > 4 || first.length > 60) return null;
  if (!words.every((word) => /^\p{Lu}[\p{L}\p{M}'’.-]*$/u.test(word))) return null;
  return notAName.test(foldWords(first)) ? null : first;
}

/** The name at the top. A file can store dates or a side column first, so a line that agrees with the email counts too. */
export function personNameOf(text: string): string | null {
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line && !titleLine.test(foldWords(line)) && !isDateLine(line));
  const top = personNameIn(lines[0] ?? "");
  if (top) return top;
  const mailboxes = (text.match(email) ?? []).map((address) => foldWords(address.split(/@|\(at\)|\[at\]/i)[0]!));
  return lines.map(personNameIn).find((name) => name && foldWords(name).split(/\s+/).some((word) => word.length > 2 && mailboxes.some((mailbox) => mailbox.includes(word)))) ?? null;
}

const variants: Record<string, string> = { i: "ıiİI", c: "cçCÇ", g: "gğGĞ", o: "oöOÖ", s: "sşSŞ", u: "uüUÜ", a: "aâAÂ" };
function namePattern(name: string): RegExp | null {
  const words = name.trim().split(/\s+/).filter((word) => /\p{L}{2}/u.test(word));
  if (words.length < 2) return null;
  const letters = (word: string) => [...foldWords(word)].map((letter) => variants[letter] ? `[${variants[letter]}]\\p{M}*` : letter.replace(/[^\p{L}\p{N}]/gu, "\\$&") + "\\p{M}*").join("");
  return new RegExp(`(?<!\\p{L})${words.map(letters).join("\\s+")}(?!\\p{L})`, "giu");
}

/** True for ten digits that are not dates, or seven after a word such as "Tel". */
function isPhone(match: string, line: string): boolean {
  const digits = match.replace(/\D/g, "").length;
  if (/^\+|^00/.test(match) || /^\(?0[1-9]\d{2}\)?[ .-]?\d{3}/.test(match)) return digits >= 9;
  if (match.replace(dates, "").replace(/\D/g, "").length < 5) return false;
  return digits >= 10 || (digits >= 7 && phoneLabel.test(foldWords(line)));
}

export function hasContactDetails(text: string): boolean {
  return text.search(email) >= 0 || /@/.test(text) || text.search(link) >= 0 || (text.match(digitRun) ?? []).some((run) => isPhone(run, text));
}

/** Separators that stood between two removed details. */
const tidy = (line: string) => line.replace(/\(\s*\)|\[\s*\]|<\s*>/g, "").replace(/(?:\s*[|·•;]\s*){2,}/g, " | ").replace(/^[\s|·•,;:–—]+(?=\S)/u, (mark) => /^\s*[•·–—]\s+$/.test(mark) ? mark : "")
  .replace(/[\s|·,;]+$/u, "").replace(/[^\S\n]{2,}/g, " ").trim();

function removeOnce(text: string, names: readonly (RegExp | null)[], removed: Set<Removed>): string {
  const kept: string[] = [];
  let seen = 0;
  for (const raw of text.split("\n")) {
    let line = raw.trim();
    if (!line) { if (kept.length && kept.at(-1) !== "") kept.push(""); continue; }
    const inHeader = seen < 10;
    seen += 1;
    const folded = foldWords(line.replace(/^[\s•·*-]+/, ""));
    if (personalLabel.test(folded)) { removed.add("personal"); continue; }
    const streetWords = (folded.match(turkishStreet) ?? []).length;
    if (addressLabel.test(folded) || (/\d/.test(line) && (streetWords >= 2 || (inHeader && (streetWords >= 1 || street.test(folded)))))) {
      // A header often has everything on one line. Only the parts that name a street go.
      const parts = line.split(/\s*[|·•]\s*/);
      const rest = parts.length > 1 ? parts.filter((part) => {
        const words = foldWords(part);
        return !(addressLabel.test(words) || (/\d/.test(part) && ((words.match(turkishStreet) ?? []).length || street.test(words))));
      }) : [];
      removed.add("address");
      if (!rest.length) continue;
      line = rest.join(" | ");
    }
    const before = line;
    const take = (kind: Removed, pattern: RegExp, only: (match: string) => boolean = () => true) => {
      line = line.replace(pattern, (match: string) => {
        if (!only(match)) return match;
        removed.add(kind);
        return "";
      });
    };
    take("email", email);
    take("link", link);
    if (inHeader || /^(?:website|web|web sitesi|portfolio|portfolyo|blog)\s*:/.test(folded)) take("link", bareDomain);
    take("phone", digitRun, (match) => isPhone(match, before));
    for (const name of names) if (name) take("name", name);
    if (inHeader && postcode.test(line) && !/(?:19|20)\d{2}/.test(line) && line.length < 80) {
      removed.add("address");
      line = line.replace(postcode, "");
    }
    if (line !== before) {
      line = tidy(line);
      if (!line || onlyLabels.test(foldWords(line))) continue;
    }
    kept.push(line);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function cutAtLine(text: string): string {
  const part = text.slice(0, shareableCharacters).replace(/[\ud800-\udbff]$/, "");
  const end = part.lastIndexOf("\n");
  return (end > shareableCharacters / 2 ? part.slice(0, end) : part).trim();
}

/** Taking one detail out can bring two halves of another together, or move a line up into the header. */
function removeAll(source: string, names: readonly (RegExp | null)[], removed: Set<Removed>): string {
  let text = source;
  for (let round = 0; round < 20; round++) {
    const next = removeOnce(text, names, removed);
    if (next === text) return text;
    text = next;
  }
  return text;
}

/**
 * The part of a CV that may go to the AI model: no name, email, phone, links,
 * street address or personal data, as far as they can be recognised.
 */
export function shareableText(source: string, accountName = ""): ShareableText {
  const plain = source.normalize("NFKC").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/[\p{Cf}]|(?!\n)\p{Cc}/gu, "");
  const removed = new Set<Removed>();
  const text = removeAll(plain, [accountName, personNameOf(plain) ?? ""].map(namePattern), removed);
  const cut = text.length > shareableCharacters;
  return { text: cut ? cutAtLine(text) : text, removed: [...removed], cut };
}

/** The server's check of what it was asked to send. It never sends anything but the text the person could see. */
export function isShareable(text: string, accountName = ""): boolean {
  return text.length > 0 && text.length <= shareableCharacters && removeAll(text, [namePattern(accountName)], new Set()) === text;
}
