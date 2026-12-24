import { languageOf, type EmailLanguage } from "../campaigns/contract";

/**
 * Checks an answer against what really happened. A model sometimes says "I saved
 * it" without calling a tool, and instructions alone do not prevent that. So code
 * finds the sentences that no tool result supports before the answer is stored.
 * Only clear forms count: a false claim may be missed, a true one should pass.
 */
export type Evidence = {
  /** Tools that worked in this turn, and in the turns before it. */
  done: readonly string[];
  earlier: readonly string[];
  /** Everything the person wrote and every tool result. */
  text: string;
};
export type Doubt = { sentence: string; why: "action" | "promise" | "length" | "pronoun" };

type Action = {
  /** What Karera says it did itself. */
  en: string; tr: string;
  /** What is said to have happened to a record. */
  enState?: string; trState?: string;
  /** Tools that can make it true. An empty list: the assistant can never have done it. */
  by: readonly string[] | "any";
  /** Tools that can show how the record stands, besides the usual ones. */
  seenBy?: readonly string[];
};
const saving = ["save_preference", "answer_preference", "mark_job", "add_contact", "build_campaign", "update_campaign", "edit_campaign_email", "edit_draft", "draft_email", "prepare_application"];
const changing = ["update_campaign", "edit_campaign_email", "edit_draft", "build_campaign", "mark_job", "save_preference", "answer_preference"];
const records = ["show_status", "show_activity", "read_application", "read_campaign", "read_research", "request_submission", "request_sending", "prepare_application", "pause_campaign"];
const actions: Action[] = [
  { en: "sent|submitted|emailed|e-mailed|forwarded|mailed|messaged|applied(?!\\s+(?:the|your|this|that)\\s+(?:change|edit|filter))", enState: "sent|submitted|emailed|forwarded",
    tr: "gönderdim|yolladım|ilettim|başvurdum|başvuru yaptım|başvurunu(?:zu)? yaptım", trState: "gönderildi|iletildi|yollandı", by: [] },
  { en: "approved", enState: "approved", tr: "onayladım", trState: "onaylandı", by: [], seenBy: ["read_profile"] },
  { en: "booked|reminded|contacted|phoned|notified|withdrew|withdrawn", enState: "booked|withdrawn", tr: "hatırlattım|randevu aldım|geri çektim", trState: "geri çekildi", by: [] },
  { en: "deleted|erased|cancelled|canceled", enState: "deleted|erased|cancelled|canceled", tr: "sildim|iptal ettim", trState: "silindi|iptal edildi", by: ["update_campaign"] },
  { en: "removed", enState: "removed", tr: "kaldırdım|çıkardım", trState: "kaldırıldı|çıkarıldı", by: ["update_campaign", "mark_job", "edit_campaign_email", "edit_draft", "show_jobs"] },
  { en: "saved|stored|noted|recorded|added|bookmarked", enState: "saved|stored|added|bookmarked", tr: "kaydettim|ekledim|not ettim|not aldım", trState: "kaydedildi|eklendi|not edildi", by: saving, seenBy: ["read_profile", "search_jobs"] },
  { en: "hidden|hid", enState: "hidden", tr: "gizledim", trState: "gizlendi", by: ["mark_job"], seenBy: ["search_jobs"] },
  { en: "paused|stopped", enState: "paused", tr: "durdurdum|duraklattım", trState: "durduruldu|duraklatıldı", by: ["pause_campaign"] },
  { en: "resumed|restarted|reactivated", enState: "resumed|restarted|reactivated", tr: "devam ettirdim|yeniden başlattım", trState: "yeniden başlatıldı", by: [] },
  { en: "changed|updated|edited|rewrote|rewritten|renamed|shortened|adjusted|corrected|scheduled|moved", enState: "changed|updated|renamed|shortened", tr: "değiştirdim|güncelledim|düzenledim|kısalttım|düzelttim|ayarladım|planladım",
    trState: "değiştirildi|güncellendi|kısaltıldı", by: changing, seenBy: ["read_job"] },
  { en: "created|built", tr: "oluşturdum|kurdum", by: ["build_campaign", "draft_email", "prepare_application", "research_company"] },
  { en: "drafted|wrote|written", tr: "yazdım", by: ["draft_email", "edit_draft", "edit_campaign_email", "build_campaign", "update_campaign"] },
  { en: "prepared|filled in|filled out", tr: "hazırladım|doldurdum", by: ["prepare_application", "draft_email", "build_campaign", "request_submission", "request_sending", "read_application"] },
  { en: "searched|checked|looked|researched|reviewed|verified", tr: "baktım|aradım|araştırdım|kontrol ettim|inceledim|okudum", by: "any" },
];

const end = String.raw`(?![\p{L}\p{N}])`;
const start = String.raw`(?<![\p{L}\p{N}])`;
const adverbs = String.raw`(?:(?:just|now|already|also|successfully|then|both|all|gone ahead and|went ahead and)\s+)*`;
const patterns = actions.map(({ en, tr, enState, trState, ...tools }) => ({
  ...tools,
  own: new RegExp(String.raw`${start}(?:i(?:['’]ve|\s+have)?\s+${adverbs}(?:${en})|${tr})${end}`, "iu"),
  // "Saved." and "Done, sent it." leave out the "I".
  bare: new RegExp(String.raw`^(?:(?:done|ok|okay|sure|great|yes|all set|perfect)[\s,.!:;–—-]+)*${adverbs}(?:${en})(?:\s+(?:it|them|that|this|the|your|both|all|to your)${end}|\s*(?:[.!,]|$))`, "iu"),
  state: enState || trState ? new RegExp(String.raw`${start}(?:(?:is|are|was|were|been)\s+${adverbs}(?:${enState})|${trState})${end}`, "iu") : null,
}));

/** What the assistant cannot do later by itself. */
const promises = new RegExp([
  String.raw`${start}i(?:['’]ll|\s+will|['’]m going to|\s+am going to)\s+${adverbs}(?:remind|notify|alert|(?:let you know|tell you|update you) (?:when|if|as soon|once)|keep (?:an eye|watching|checking|monitoring|looking|track)|monitor|watch for|send (?:it|them|the|your|this)|submit|email|apply|get back to you|check back)${end}`,
  String.raw`${start}(?:hatırlatacağım|hatırlatırım|haber vereceğim|haber veririm|takip edeceğim|göndereceğim|gönderirim|başvuracağım|bildireceğim|bildiririm)${end}`,
].join("|"), "iu");

/** Before the verb, these make the statement its opposite, a condition or a rule. */
const reversed = /(?<!\p{L})(?:no|not|nothing|never|none|nobody|neither|without|until|unless|once|when|whenever|if|after|before|only|can|could|would|should|must|to be|will be|hiçbir|hiçbiri|henüz|değil|eğer|olmadan|önce|sonra)(?!\p{L})|n['’]t(?!\p{L})/iu;
const earlierWords = /(?<!\p{L})(?:already|earlier|before|previously|yes|zaten|daha önce|önceden|evet|az önce)(?!\p{L})/iu;

const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?…]["”’)*]*)\s+|\n+/u).filter((part) => part.trim());

/** Karera's own statements. Quoted text and the draft of an email speak for someone else. */
function statements(reply: string): { sentence: string; line: string }[] {
  let quoted = false;
  let draft = false;
  return sentencesOf(reply).flatMap((sentence) => {
    const text = sentence.replace(/[*_`#]/g, "").trim();
    if (draft || text.startsWith(">")) return [];
    if (/^(?:subject|konu):/iu.test(text) || /^(?:hi|hello|dear|merhaba|sayın)(?!\p{L})[^.!?]{0,60},$/iu.test(text)) { draft = true; return []; }
    let line = "";
    for (const part of text.split(/(["“”«»])/)) {
      if (/^["“”«»]$/.test(part)) quoted = part === '"' ? !quoted : part === "“" || part === "«";
      else if (!quoted) line += part;
    }
    line = line.replace(/^\s*(?:[-•]|\d+[.)])\s+/, "").trim();
    return line && !line.endsWith("?") ? [{ sentence, line }] : [];
  });
}

const numberWords: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10,
};
const amount = String.raw`\d+(?:[.,]\d+)?|${Object.keys(numberWords).join("|")}`;
const lengthPattern = new RegExp(String.raw`${start}(?:(${amount})\s*(?:-|–|to|or|ila|veya)\s*)?(${amount})(?:\s*\+)?[\s-]+(?:(and a half|buçuk)\s+)?(years?|yıl|sene|months?|ay)(?:\s+(and a half))?(?=${end}|l[ıi]k|d[ıi]r|dan)`, "giu");
function lengthsIn(text: string): string[] {
  const value = (word: string) => numberWords[word.toLowerCase()] ?? Number(word.replace(",", "."));
  return [...text.matchAll(lengthPattern)].flatMap(([, from, to, half, unit, after]) => {
    const kind = /^(?:year|yıl|sene)/iu.test(unit ?? "") ? "y" : "m";
    return [...(from ? [value(from) + kind] : []), value(to ?? "") + (half || after ? 0.5 : 0) + kind];
  });
}
function knownLengths(text: string): Set<string> {
  // "A year" is often not a length at all, as in "50,000 a year".
  const known = new Set([...lengthsIn(text), "1y", "1m"]);
  // "2 years 5 months" may be told as "about two and a half years".
  for (const [, years, months] of text.matchAll(/(\d+) years? (\d+) months?/g)) {
    if (Number(months) >= 4 && Number(months) <= 8) known.add(Number(years) + 0.5 + "y");
    if (Number(months) >= 10) known.add(Number(years) + 1 + "y");
  }
  return known;
}

const pronouns: [RegExp, RegExp][] = [
  [/(?<!\p{L})(?:she|her|hers|herself)(?!\p{L})/iu, /(?<!\p{L})(?:she|her|hers|mrs|ms)(?!\p{L})/iu],
  [/(?<!\p{L})(?:he|him|his|himself)(?!\p{L})/iu, /(?<!\p{L})(?:he|him|his|mr)(?!\p{L})/iu],
];

/** Sentences of an answer that nothing supports. */
export function doubtsIn(reply: string, { done, earlier, text }: Evidence): Doubt[] {
  const all = [...done, ...earlier];
  const lengths = done.some((tool) => tool === "read_profile" || tool === "read_job") || earlier.includes("read_profile") ? knownLengths(text) : null;
  // "Her" is an everyday word in Turkish.
  const english = languageIn(reply) === "en";
  return statements(reply).flatMap(({ sentence, line }): Doubt[] => {
    const usable = earlierWords.test(line) ? all : done;
    for (const { by, seenBy = [], own, bare, state } of patterns) {
      const supported = by === "any" ? all.length > 0 : by.some((tool) => usable.includes(tool));
      if (supported) continue;
      const claim = own.exec(line) ?? bare.exec(line);
      if (claim && !reversed.test(line.slice(0, claim.index))) return [{ sentence, why: "action" }];
      const standing = state?.exec(line);
      if (standing && !reversed.test(line.slice(0, standing.index)) && ![...records, ...seenBy].some((tool) => all.includes(tool))) return [{ sentence, why: "action" }];
    }
    const promise = promises.exec(line);
    if (promise && !reversed.test(line.slice(0, promise.index))) return [{ sentence, why: "promise" }];
    if (lengths && lengthsIn(line).some((length) => !lengths.has(length))) return [{ sentence, why: "length" }];
    if (english && pronouns.some(([used, given]) => used.test(line) && !given.test(text))) return [{ sentence, why: "pronoun" }];
    return [];
  });
}

/** Short answers have few common words, but almost always a Turkish letter. */
export const languageIn = (text: string): EmailLanguage => /[ığşİ]/u.test(text) ? "tr" : languageOf(text);

const instead: Record<"shown" | "unknown" | "nothing", Record<EmailLanguage, string>> = {
  shown: { en: "The result is shown above.", tr: "Sonuç yukarıda." },
  unknown: { en: "I could not confirm that.", tr: "Bunu doğrulayamadım." },
  nothing: { en: "I could not do that, and nothing was changed.", tr: "Bunu yapamadım ve hiçbir şey değişmedi." },
};
/** The answer without the sentences that are not true. A pronoun alone is not worth a gap. */
export function withoutDoubts(reply: string, evidence: Evidence, language: EmailLanguage): string {
  const doubts = doubtsIn(reply, evidence).filter(({ why }) => why !== "pronoun");
  if (!doubts.length) return reply;
  const wrong = new Set(doubts.map(({ sentence }) => sentence));
  const rest = reply.split("\n").map((line) => sentencesOf(line).filter((sentence) => !wrong.has(sentence)).join(" ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (/\p{L}{2}/u.test(rest)) return rest;
  return instead[doubts.every(({ why }) => why === "length") ? "unknown" : evidence.done.length ? "shown" : "nothing"][language];
}

const reasons: Record<Doubt["why"], string> = {
  action: "no tool did this in this answer", promise: "Karera cannot do this later by itself", length: "this length of time is in no tool result", pronoun: "nothing says whether this person is a man or a woman",
};
/** Asks the model for the answer again. It holds only the model's own words and names of tools. */
export const correction = (doubts: readonly Doubt[], done: readonly string[]) => `Your answer was checked against what really happened. These sentences are not supported:
${doubts.map(({ sentence, why }) => `- ${JSON.stringify(sentence.slice(0, 300))}: ${reasons[why]}`).join("\n")}
Tools that worked in this answer: ${[...new Set(done)].join(", ") || "none"}.
Write the whole answer again for the person, in the same language, with only what is true. If something they asked for was not done, say so plainly and say how they can do it. Do not mention this check.`;
