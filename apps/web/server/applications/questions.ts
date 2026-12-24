import type { FormField } from "./form";

/** Compare text without case, accents, punctuation or spacing. */
export function normalizeText(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[ıİ]/g, "i").toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

export type QuestionTopic = "legal" | "visa" | "demographic" | "salary" | "consent" | "general";

// Checked in this order, against normalized text. English and Turkish, because both appear on
// the boards people use. A false match only means the person answers by hand, so these lean wide.
const topics: [Exclude<QuestionTopic, "general">, RegExp][] = [
  ["consent", /\b(consent\w*|i (?:hereby |have read|agree|acknowledge|accept|understand|certify|confirm|authori[sz]e)|do you (?:agree|acknowledge|accept)|by (?:submitting|applying|checking|clicking|selecting)|privacy|terms (?:and|of)|gdpr|kvkk|aydinlatma|onayliyorum|kabul ediyorum|acik riza|data (?:processing|protection|retention)|talent (?:pool|community)|future (?:opportunities|openings|roles|jobs)|marketing (?:e ?mails?|messages?|communications?|purposes?|materials?)|sms|text messages?|whatsapp|e? ?signature|sign your)\b/],
  ["visa", /\b(visas?|vize\w*|sponsor\w*|work (?:permit|authori[sz]ation|eligibility|rights?)|right to (?:live|work)|work status|without (?:any )?restrictions?|residen(?:ce|cy) (?:permit|status)|employer support|(?:authori[sz]ed|authori[sz]ation|eligible|legally|permitted|entitled|allowed) (?:to )?(?:legally )?(?:work|be employed)|employment authori[sz]ation|immigration|citizen\w*|vatandas\w*|nationalit\w*|uyruk\w*|permanent resident\w*|green card|calisma izn\w*|oturma izn\w*|h ?1b|opt|cpt)\b/],
  ["salary", /\b(salar\w*|compensation|maas\w*|ucret\w*|(?:pay|earnings?) (?:range|expect\w*|rate|requirement\w*)|(?:desired|expected|current|target) (?:pay|rate|wage|ctc|earnings|package|ote)|remuneration|wages?|hourly rate|day rate|total rewards|equity expect\w*|ucret beklenti\w*|(?:expected|annual|yearly) package|(?:minimum|acceptable|hourly|annual) pay|(?:want|like|hope|expect|wish) to (?:earn|be paid))\b/],
  ["demographic", /\b(gender|sex|sexual\w*|transgender|cinsiyet\w*|pronouns?|race|racial|ethnic\w*|hispanic|latin[oax]|veteran\w*|military|asker\w*|disab\w*|engel\w*|medical|health condition\w*|religio\w*|age|how old|yasiniz|date of birth|birth ?(?:date|day)|dogum\w*|marital|married|medeni|dependents|identify as|how (?:do )?you (?:self )?identify|people? of colou?r|person of colou?r|pregnan\w*|lgbt\w*|first generation|neurodiver\w*|accommodations?|adjustments?)\b/],
  ["legal", /\b(criminal\w*|convict\w*|felon\w*|sabika\w*|background (?:check|screen\w*)|drug (?:test|screen)\w*|non ?compet\w*|non ?solicit\w*|restrictive covenant\w*|confidentiality|non ?disclosure|legal\w*|lawsuit|arrest\w*|terminated|u s person|export (?:control\w*|licen[sc]\w*|compliance)|sanction\w*|clearance|conflicts? of interest|relatives?|related to (?:any|an|a|someone|anyone)|family members?|government (?:official|employee)s?|(?:18|eighteen) years|(?:at least|over|under) (?:18|21)|identity (?:number|card)|passport|national id|tckn|tc kimlik\w*|kimlik n\w*|social security|ssn|driver s licen[sc]e|debarred|bound by|(?:employment|post employment) (?:agreements?|restrictions?|obligations?)|dismissed|fired)\b/],
];
const plainName = /^(?:(?:your|full|legal|first|last|given|family|middle|sur|preferred) )*(?:name|surname)(?: (?:first|last|as (?:it appears|shown) .*))*$/;

export function questionTopic(field: Pick<FormField, "label" | "help" | "section" | "kind" | "options" | "key">): QuestionTopic {
  if (field.section === "demographic") return "demographic";
  if (field.section === "consent" || /^(?:consent\[|gdpr_)/.test(field.key)) return "consent";
  const label = normalizeText(field.label);
  // "Legal name" is a name, not a legal question.
  if (plainName.test(label)) return "general";
  const text = label + " " + normalizeText(field.help ?? "");
  for (const [topic, pattern] of topics) if (pattern.test(text)) return topic;
  // A lone tick box is an agreement, whatever it says.
  if (field.kind === "checkboxes" && field.options?.length === 1) return "consent";
  return "general";
}

export const topicReason: Record<Exclude<QuestionTopic, "general">, string> = {
  legal: "This is a legal question, so only you can answer it.",
  visa: "Questions about work permission are yours to answer.",
  demographic: "This is about you personally. Answer it only if you want to.",
  salary: "Only you can state pay expectations.",
  consent: "Only you can agree to this.",
};
