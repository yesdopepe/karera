import { mailboxName } from "./official-contacts";
import { foldWords } from "./text";

export type Verification = "unverified" | "verified" | "risky" | "invalid";
export type RankInput = { email: string | null; title: string | null; source: string | null; verification: Verification };

const families: [string, RegExp][] = [
  ["engineering", /engineer|developer|software|backend|frontend|full.?stack|devops|\bsre\b|platform|infrastructure|muhendis|yazilim|gelistirici|\bcto\b|technology|technical/],
  ["data", /\bdata\b|machine learning|\bml\b|\bai\b|analytics|scientist|\bveri\b|analist|analyst/],
  ["product", /product|urun/],
  ["design", /design|\bux\b|\bui\b|tasarim/],
  ["marketing", /marketing|growth|content|brand|pazarlama/],
  ["sales", /sales|account executive|business development|satis/],
  ["finance", /finance|accounting|finans|muhasebe/],
  ["support", /support|customer success|destek/],
];
const familyOf = (text: string) => families.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
const recruiting = /recruit|talent|hiring|people (?:operations|partner|team)|\bhr\b|human resources|insan kaynaklari|ise alim|sourcer/;
const leading = /\b(?:head|lead|director|manager|vp|vice president|chief|cto|principal|mudur|yonetici|direktor|lider|takim lideri)\b/;
const founding = /founder|\bceo\b|kurucu|genel mudur/;

/** A plain order with a reason a person can disagree with. No hidden model score. */
export function rankContact(contact: RankInput, roleTitle: string | null): { score: number; reason: string } {
  const title = foldWords(contact.title ?? "");
  const role = familyOf(foldWords(roleTitle ?? ""));
  const shared = familyOf(title).find((family) => role.includes(family));
  let score = 10;
  let reason = "Works at the company. The role is not known to relate to yours.";
  const mailbox = contact.email ? mailboxName(contact.email) : null;
  if (mailbox === "Hiring team") [score, reason] = [90, "The company's own address for applicants."];
  else if (recruiting.test(title)) [score, reason] = [85, "Works in recruiting, so this message is part of their job."];
  else if (shared && leading.test(title)) [score, reason] = [80, `Leads ${shared} work, the area of the role you chose.`];
  else if (founding.test(title)) [score, reason] = [50, "Runs the company. Best for small teams."];
  else if (shared) [score, reason] = [55, `Works in ${shared}, the area of the role you chose.`];
  else if (mailbox === "General inbox") [score, reason] = [45, "A general address. Someone has to pass your message on."];
  else if (mailbox) [score, reason] = [15, "Meant for customers or press, not for applicants."];
  else if (leading.test(title)) [score, reason] = [30, "Leads a team, but not one that matches the role you chose."];
  // An address that may bounce should not outrank one that works.
  score += { verified: 5, unverified: 0, risky: -10, invalid: -100 }[contact.verification];
  return { score, reason };
}
