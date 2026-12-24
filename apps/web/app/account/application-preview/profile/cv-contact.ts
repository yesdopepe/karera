import { unzipSync } from "fflate";
import { monthBefore, presentWord } from "@/server/cv/dates";
import { foldWords } from "@/server/research/text";

import { personNameOf } from "../../cv/shareable-text";
import { knownCity, readCvText } from "../../onboarding/cv-intake";
import { isValidApplicationField, type ApplicationFieldKey } from "../greenhouse/answers";

type Contact = Partial<Record<ApplicationFieldKey, string>>;

// Word often stores the profile URL behind a display name. Resolve only a
// visible link in a LinkedIn-labelled paragraph near the start of the body.
// Never navigate to a relationship target or copy unrelated hyperlinks.
function wordProfiles(bytes: Uint8Array): string[] {
  const doc = "word/document.xml", rel = "word/_rels/document.xml.rels";
  const seen = new Set<string>();
  const files = unzipSync(bytes, { filter(entry) {
    if (entry.name !== doc && entry.name !== rel) return false;
    if (seen.has(entry.name) || entry.originalSize > 1048576 || entry.size > 1048576) throw new Error();
    seen.add(entry.name);
    return true;
  } });
  if (!files[rel] || !files[doc]) return [];
  function parse(bytes: Uint8Array) {
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error();
    return new DOMParser().parseFromString(xml, "text/xml");
  }
  const relationships = parse(files[rel]);
  const document = parse(files[doc]);
  const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const ids = new Set<string>();
  for (const p of Array.from(document.getElementsByTagNameNS(word, "p")).slice(0, 6)) {
    if (p.parentElement?.localName !== "body" || !/\blinkedin\b/i.test(p.textContent ?? "")) continue;
    if (["vanish", "webHidden", "del", "moveFrom", "txbxContent"].some(tag => p.getElementsByTagNameNS(word, tag).length)) continue;
    for (const link of p.getElementsByTagNameNS(word, "hyperlink")) {
      const id = link.getAttributeNS(office, "id");
      if (id && link.textContent?.trim()) ids.add(id);
    }
  }
  return Array.from(relationships.getElementsByTagNameNS(
    "http://schemas.openxmlformats.org/package/2006/relationships", "Relationship"))
    .filter(node => ids.has(node.getAttribute("Id") ?? "") && node.getAttribute("Type") === office + "/hyperlink" &&
      node.getAttribute("TargetMode") === "External")
    .map(node => node.getAttribute("Target") ?? "");
}

const allSame = (values: string[]) => new Set(values).size === 1 ? values[0] : undefined;

/** github.com/ada and http://… become the https address a form asks for. */
function linksIn(text: string, links: readonly string[]): Contact {
  const clean = (found: readonly string[]) => found.map((url) => "https://" + url.replace(/^https?:\/\//i, "").replace(/[.,;:/]+$/, ""));
  const written = clean(text.match(/(?:https?:\/\/|www\.|(?<![\w.@/])(?=(?:linkedin|github)\.com\/))[^\s|<>()]+/gi) ?? []);
  const urls = [...clean(links), ...written];
  const host = (url: string) => /^https:\/\/(?:www\.)?([^/]+)/i.exec(url)?.[1]?.toLowerCase() ?? "";
  const profile = (pattern: RegExp) => urls.flatMap((url) => pattern.exec(url)?.[1] ?? []);
  const draft: Contact = {};
  const linkedin = allSame(profile(/^https:\/\/(?:www\.|tr\.)?linkedin\.com\/in\/([\w%-]+)$/i));
  if (linkedin) draft.linkedinUrl = "https://www.linkedin.com/in/" + linkedin;
  const github = allSame(profile(/^https:\/\/(?:www\.)?github\.com\/([\w-]+)$/i));
  if (github) draft.githubUrl = "https://github.com/" + github;
  const portfolio = allSame(written.filter((url) => !/(?:^|\.)(?:linkedin|github)\.com$/.test(host(url))));
  if (portfolio) draft.portfolioUrl = portfolio;
  return draft;
}

const bachelor = /(?<!\p{L})(?:b\.?sc|b\.?a|b\.?eng|bachelor(?:'?s)?(?: degree)?(?: of (?:science|arts|engineering))?|lisans(?: derecesi)?)(?![\p{L}])\.?/iu;
const otherDegree = /yuksek lisans|on ?lisans|\bmaster|\bm\.?sc\b|\bmba\b|\bph\.?d\b|doktora|doctorate|high school|\blise\b/u;
const school = /universit|college|institute of technology/;
const fromYear = new RegExp(`\\s*\\(?(?<!\\p{L})${monthBefore}(?:19|20)\\d{2}.*$`, "iu");
const unfinished = /expected|beklenen|ongoing|not completed|dropped|terk/;

/** Only one bachelor's degree with its school and a year that has passed. Anything less clear stays blank. */
function finishedBachelor(lines: readonly string[]): Contact {
  const found = lines.flatMap((line, index) => bachelor.test(line) && !otherDegree.test(foldWords(line)) ? [index] : []);
  if (found.length !== 1) return {};
  const at = found[0]!;
  const near = [lines[at]!, ...[lines[at + 1], lines[at - 1], lines[at + 2]].filter((line): line is string => Boolean(line) && !otherDegree.test(foldWords(line!)))];
  const parts = (line: string) => line.split(/\s*[,|·•\t]\s*|\s+[-–—]\s+/).map((part) => part.trim()).filter(Boolean);
  const university = near.flatMap(parts).find((part) => school.test(foldWords(part)) && !/\d{4}/.test(part))
    // "Example University 2020 – 2024" on one line.
    ?? near.flatMap(parts).find((part) => school.test(foldWords(part)))?.replace(fromYear, "");
  const dated = near.find((line) => /(?:19|20)\d{2}/.test(line)) ?? "";
  const year = dated.match(/(?:19|20)\d{2}/g)?.at(-1);
  if (!university || !year || Number(year) > new Date().getFullYear() || unfinished.test(foldWords(dated)) || presentWord.test(dated) || /[-–—]\s*\)?$/.test(dated)) return {};
  const subject = parts(lines[at]!).filter((part) => !school.test(foldWords(part))).map((part) => part.replace(bachelor, "").replace(/\(\s*\)/g, "")
    .replace(fromYear, "").replace(/^\s*(?:in|of)\s+/i, "").trim()).find((part) => /\p{L}{3}/u.test(part));
  return { bachelorUniversity: university, bachelorGraduationYear: year, ...(subject ? { bachelorMajor: subject } : {}) };
}

/** What the CV states clearly, for the fields of an application form. Never a guess: the person checks and saves it. */
export function contactSuggestions(text: string, links: string[] = []): Contact {
  const all = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const lines = all.slice(0, 6);
  const header = lines.join("\n");
  const draft: Contact = {};
  const email = allSame(header.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []);
  if (email) draft.email = email;
  const name = personNameOf(all.join("\n"))?.split(/\s+/);
  if (name && email) {
    draft.firstName = name.slice(0, -1).join(" ");
    draft.lastName = name.at(-1);
  }
  const phone = allSame(header.match(/\+\d[\d ().-]{6,24}\d/g) ?? []);
  if (phone && /^\d{8,15}$/.test(phone.replace(/\D/g, ""))) draft.phone = phone;
  const city = allSame(lines.flatMap((line) => line.split(/\s*[|·•\t]\s*/)).flatMap((part) => knownCity(part.replace(/^(?:location|konum|sehir|şehir|city)\s*:\s*/iu, "")) ?? []));
  if (city) draft.city = city;
  Object.assign(draft, linksIn(header, links), finishedBachelor(all));
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => value && isValidApplicationField(key as ApplicationFieldKey, value)));
}

export async function readContactSuggestions(file: File) {
  const text = await readCvText(file);
  const links = /\.docx$/i.test(file.name) ? wordProfiles(new Uint8Array(await file.arrayBuffer())) : [];
  return contactSuggestions(text, links);
}
