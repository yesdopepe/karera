import { unzipSync } from "fflate";
import { readCvText } from "../../onboarding/cv-intake";
import { isValidApplicationField } from "../greenhouse/answers";

type Contact = Partial<Record<"firstName" | "lastName" | "email" | "phone" | "linkedinUrl", string>>;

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

export function contactSuggestions(text: string, links: string[] = []): Contact {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 5);
  const header = lines.join("\n");
  const draft: Contact = {};
  const emails = new Set(header.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi));
  if (emails.size === 1) {
    const [email] = emails;
    if (isValidApplicationField("email", email)) draft.email = email;
  }
  const name = /^([\p{L}][\p{L}\p{M}’'-]+)\s+([\p{L}][\p{L}\p{M}’'-]+)$/u.exec(lines[0] ?? "");
  if (name && draft.email && !/\b(?:curriculum|vitae|resume|engineer|developer|summary|contact|profile|experience|skills|designer|student)\b/i.test(name[0]) &&
      isValidApplicationField("firstName", name[1]) && isValidApplicationField("lastName", name[2])) {
    draft.firstName = name[1];
    draft.lastName = name[2];
  }
  const phones = new Set(header.match(/\+\d[\d ().-]{6,24}\d/g));
  const [phone] = phones;
  if (phones.size === 1 && /^\d{8,15}$/.test(phone.replace(/\D/g, "")) && isValidApplicationField("phone", phone)) draft.phone = phone;
  const profiles = new Set([...links, ...(header.match(/https:\/\/[^\s|]+/gi) ?? [])]
    .filter(url => /^https:\/\/(?:www\.)?linkedin\.com\/in\/[\w%-]+\/?$/i.test(url) && isValidApplicationField("linkedinUrl", url)));
  if (profiles.size === 1) draft.linkedinUrl = [...profiles][0];
  return draft;
}

export async function readContactSuggestions(file: File) {
  const text = await readCvText(file);
  const links = /\.docx$/i.test(file.name) ? wordProfiles(new Uint8Array(await file.arrayBuffer())) : [];
  return contactSuggestions(text, links);
}
