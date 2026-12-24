export const cvFileAccept = ".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.txt,text/plain";
export const cvTextMaxCharacters = 65_536;
export const cvDocumentMaxBytes = 5 * 1024 * 1024;

type WorkMode = "any" | "remote" | "hybrid" | "onsite";
type Preferences = { role: string; location: string; workMode: WorkMode };
type Suggestions = { values: Partial<Preferences>; reasons: Partial<Record<keyof Preferences, string>> };

const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/ı/g, "i").replace(/[‐‑–]/g, "-").trim().replace(/\s+/g, " ");

function known(entries: readonly string[]) {
  return new Map(entries.map(value => [fold(value), value]));
}

// A reviewed vocabulary is intentionally conservative. Never echo arbitrary
// role/location strings, which could contain names, employers or addresses.
const roles = known([
  "AI Developer", "AI Engineer", "AI & Data Engineer", "Application Developer", "Backend Developer", "Backend Engineer",
  "Business Analyst", "Cloud Engineer", "Cybersecurity Analyst", "Data Analyst", "Data Engineer",
  "Data Scientist", "Data Engineering Intern", "Data Science Intern", "Database Administrator",
  "DevOps Engineer", "Front-end Developer", "Frontend Developer", "Frontend Engineer",
  "Full-stack Developer", "Full-stack Engineer", "Graphic Designer", "Machine Learning Engineer",
  "Mobile Developer", "ML Engineer", "NLP Engineer", "Platform Engineer", "Product Designer",
  "Product Manager", "Project Manager", "QA Engineer", "Research Assistant", "Research Engineer",
  "Site Reliability Engineer", "Software Developer", "Software Engineer", "Software Engineering Intern",
  "Software Tester", "Systems Engineer", "Technical Writer", "UI Designer", "UX Designer",
  "Web Developer", "Veri Analisti", "Veri Bilimci", "Veri Mühendisi",
  "Yapay Zekâ Mühendisi", "Yazılım Geliştirici", "Yazılım Mühendisi",
]);
const levels = known(["Junior", "Senior", "Staff", "Lead", "Principal", "Entry-level", "Mid-level", "Kıdemli"]);
function approvedRole(value: string) {
  const normalized = fold(value);
  if (roles.has(normalized)) return roles.get(normalized);
  const i = normalized.indexOf(" ");
  if (i < 0) return undefined;
  const level = levels.get(normalized.slice(0, i));
  const role = roles.get(normalized.slice(i + 1));
  return level && role ? level + " " + role : undefined;
}

const places = {
  "Türkiye": ["Ankara", "Antalya", "Bursa", "Denizli", "Diyarbakır", "Elazığ", "Eskişehir", "Gaziantep",
    "Istanbul", "İzmir", "Kayseri", "Kocaeli", "Konya", "Malatya", "Mersin", "Samsun", "Trabzon"],
  "Germany": ["Berlin", "Frankfurt", "Hamburg", "Munich"],
  "United Kingdom": ["London", "Manchester", "Edinburgh"],
  "Netherlands": ["Amsterdam", "Rotterdam", "Eindhoven"],
  "France": ["Paris", "Lyon"],
  "Ireland": ["Dublin", "Cork"],
  "Austria": ["Vienna"],
  "Switzerland": ["Zurich", "Geneva"],
  "Spain": ["Madrid", "Barcelona"],
  "Italy": ["Rome", "Milan"],
  "Sweden": ["Stockholm"],
  "Norway": ["Oslo"],
  "Denmark": ["Copenhagen"],
  "Finland": ["Helsinki", "Tampere"],
  "Poland": ["Warsaw", "Krakow"],
  "Belgium": ["Brussels"],
  "Portugal": ["Lisbon", "Porto"],
  "Hungary": ["Budapest", "Veszprém"],
  "Canada": ["Toronto", "Montreal", "Vancouver"],
  "United States": ["New York", "San Francisco", "Boston", "Seattle"],
  "United Arab Emirates": ["Dubai", "Abu Dhabi"],
  "Australia": ["Sydney", "Melbourne"],
  "Singapore": [],
} as const;
const countries = known(Object.keys(places));
const countryAliases = new Map<string, keyof typeof places>([
  ["turkey", "Türkiye"], ["tr", "Türkiye"], ["uk", "United Kingdom"],
  ["us", "United States"], ["usa", "United States"], ["uae", "United Arab Emirates"],
]);
const cities = known(Object.values(places).flat());
function approvedLocation(value: string) {
  const [first, second, ...more] = fold(value).split(",").map(part => part.trim());
  if (!first || more.length > 0) return undefined;
  const city = cities.get(first);
  const country = countries.get(second ?? first) ?? countryAliases.get(second ?? first);
  if (second === undefined) return city ?? country;
  if (!city || !country || !Object.hasOwn(places, country)) return undefined;
  const supported = places[country as keyof typeof places] as readonly string[];
  // Preserve a country only if explicitly present and matched. Never infer it.
  return supported.includes(city) ? city + ", " + country : undefined;
}

/** The city in "Istanbul, Türkiye", when both are known names. */
export function knownCity(value: string): string | undefined {
  return approvedLocation(value) ? cities.get(fold(value).split(",")[0].trim()) : undefined;
}

const labels = {
  targetRole: new Set(["preferred role", "target role", "desired role", "preferred job title", "hedef pozisyon", "tercih edilen pozisyon"]),
  historyRole: new Set(["job title", "current title", "current role", "professional title", "most recent job title", "mevcut unvan", "is unvani"]),
  location: new Set(["preferred location", "target location", "location preference", "preferred work location", "tercih edilen konum", "tercih edilen sehir"]),
  workMode: new Set(["preferred work mode", "preferred work arrangement", "work mode preference", "preferred workplace type",
    "tercih edilen calisma bicimi", "calisma bicimi tercihi"]),
};
const modes = new Map<string, WorkMode>([
  ["remote", "remote"], ["fully remote", "remote"], ["100% remote", "remote"], ["uzaktan", "remote"],
  ["hybrid", "hybrid"], ["hibrit", "hybrid"], ["onsite", "onsite"], ["on-site", "onsite"],
  ["in-office", "onsite"], ["in office", "onsite"], ["ofiste", "onsite"],
  ["any", "any"], ["no preference", "any"], ["fark etmez", "any"],
]);
const historicalHeadings = new Set(["experience", "work experience", "employment history", "professional experience", "is deneyimi", "deneyim"]);
const otherHeadings = new Set(["education", "skills", "projects", "certifications", "summary", "interests", "references",
  "contact", "languages", "volunteering", "selected projects", "activity and leadership", "technical skills", "egitim", "beceriler", "projeler", "sertifikalar", "iletisim", "diller"]);

function unanimous<T>(values: (T | undefined)[]) {
  const [first] = values;
  return first !== undefined && values.every(value => value === first) ? first : undefined;
}

// Only a single ongoing employment title in a dated, tab-separated row.
// A company address, prior job or volunteer title is not a job preference.
export function currentEmploymentTitle(text: string) {
  const titles: (string | undefined)[] = [];
  let experience = false;
  for (const raw of text.split(/\r?\n|\r/)) {
    const line = raw.trim();
    const heading = fold(line.replace(/:$/, ""));
    if (historicalHeadings.has(heading)) { experience = true; continue; }
    if (otherHeadings.has(heading)) { experience = false; continue; }
    if (!experience || line.length > 180) continue;
    const parts = line.split(/\t+/);
    if (parts.length === 2 && /^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) )?(?:19|20)\d{2} *[-—] *(?:present|current)$/u.test(fold(parts[1]))) {
      titles.push(approvedRole(parts[0]));
    }
  }
  return unanimous(titles);
}

/** No I/O, inferred address, skills-based guess or copying arbitrary CV text. */
export function suggestFromCv(text: string): Suggestions {
  if (text.length > cvTextMaxCharacters) return { values: {}, reasons: {} };
  const targets: (string | undefined)[] = [];
  const headline: string[] = [];
  const history: (string | undefined)[] = [];
  const locations: (string | undefined)[] = [];
  const workModes: (WorkMode | undefined)[] = [];
  let inHistory = false;
  let inHeader = true;
  let lineNumber = 0;
  for (const raw of text.split(/\r?\n|\r/)) {
    const line = raw.trim().replace(/^(?:[-*•]\s+|#+\s+)/, "").replace(/\*\*/g, "");
    if (!line) continue;
    lineNumber++;
    const heading = fold(line.replace(/:$/, ""));
    if (historicalHeadings.has(heading)) { inHistory = true; inHeader = false; continue; }
    if (otherHeadings.has(heading)) { inHistory = false; inHeader = false; continue; }
    const match = /^([^:：]{1,48})[:：]\s*(.*)$/.exec(line);
    if (match) {
      const key = fold(match[1]);
      const answer = match[2].length <= 120 ? match[2] : "";
      if (labels.targetRole.has(key)) targets.push(approvedRole(answer));
      else if (labels.historyRole.has(key) || (inHistory && key === "role")) history.push(approvedRole(answer));
      else if (labels.location.has(key)) locations.push(approvedLocation(answer));
      else if (labels.workMode.has(key)) workModes.push(modes.get(fold(answer)));
    } else if (inHeader && lineNumber <= 6) {
      // The title under the name, alone or as "Title · City · email". It says what the
      // person does now, so older jobs do not cancel it. The city is where they live,
      // not where they want to work, so it is not suggested.
      headline.push(...line.split(/\s*[|·•\t]\s*|\s+[-–—]\s+/).map(approvedRole).filter((title) => title !== undefined));
    } else if (inHistory && line.length <= 180) {
      const parts = line.split(/\s+[|·]\s+/);
      const end = parts.at(-1) ?? "";
      // A known role followed by employer and dated range, never a bare skill.
      if (parts.length >= 2 && /\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|present|current|gunumuz)\s*$/i.test(fold(end))) {
        history.push(approvedRole(parts[0]));
      }
    }
  }
  const values: Suggestions["values"] = {};
  const reasons: Suggestions["reasons"] = {};
  const stated = [targets, headline, history].find((titles) => titles.length > 0);
  const role = stated ? unanimous(stated) : currentEmploymentTitle(text);
  const location = unanimous(locations);
  const workMode = unanimous(workModes);
  if (role) {
    values.role = role;
    reasons.role = targets.length ? "listed as your target role." : "a job title you have held. Change it if you want something else.";
  }
  if (location) {
    values.location = location;
    reasons.location = "listed as your preferred location.";
  }
  if (workMode) {
    values.workMode = workMode;
    reasons.workMode = "listed as your preferred arrangement.";
  }
  return { values, reasons };
}

const allowedTypes = {
  txt: "text/plain",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
function kindOf(file: File): keyof typeof allowedTypes | null {
  const ext = /\.(pdf|docx|txt)$/i.exec(file.name)?.[1].toLowerCase() as keyof typeof allowedTypes | undefined;
  const type = file.type.split(";")[0].toLowerCase();
  return ext && (!type || type === allowedTypes[ext]) ? ext : null;
}

export async function readCvText(file: File): Promise<string> {
  const kind = kindOf(file);
  if (!kind) throw new Error("Choose a PDF, DOCX or TXT file.");
  if (file.size === 0) throw new Error("This file is empty. Choose another one, or continue without a CV.");
  const maxBytes = kind === "txt" ? cvTextMaxCharacters : cvDocumentMaxBytes;
  if (file.size > maxBytes) throw new Error(kind === "txt"
    ? "This text file is larger than 64 KB. Choose a smaller one."
    : "This file is larger than 5 MB. Choose a smaller one.");
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length || bytes.length > maxBytes) throw new Error();
    let text: string;
    if (kind === "pdf") {
      const { readPdfCv } = await import("./cv-pdf");
      text = await readPdfCv(bytes);
    } else if (kind === "docx") {
      const { readDocxCv } = await import("./cv-docx");
      text = readDocxCv(bytes);
    } else {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
    if (!text.trim() || text.length > cvTextMaxCharacters || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(text)) {
      throw new Error();
    }
    return text;
  } catch {
    // No parser diagnostics: those may include untrusted/private document text.
    throw new Error("Karera found no text it can read in this file. Try a PDF exported from your editor, an unlocked DOCX, or paste the text.");
  }
}

