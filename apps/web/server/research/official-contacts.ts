import { onCompanyHost, type PageKind } from "./site";
import type { PageText } from "./page-text";
import { foldWords } from "./text";

export type FoundContact = {
  name: string; title: string | null; email: string; source: "company_official" | "hunter" | "user";
  sourceUrl: string | null; confidence: number | null;
  /** Listed on this server for tests, so it needs no other check. */
  forTests?: boolean;
};

const addressPattern = /[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}/gi;
const freeMail = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "yahoo.com.tr",
  "icloud.com", "me.com", "mac.com", "aol.com", "gmx.com", "gmx.de", "gmx.net", "web.de", "proton.me", "protonmail.com", "yandex.com",
  "yandex.com.tr", "yandex.ru", "mail.com", "mail.ru", "mynet.com", "hotmail.com.tr", "outlook.com.tr", "zoho.com", "tutanota.com", "fastmail.com"]);
/** Mailboxes for machines, legal duties or complaints. Not a place for a job seeker. */
const unsuitable = /^(?:no-?reply|do-?not-?reply|bounces?|mailer-daemon|postmaster|abuse|security|privacy|gdpr|kvkk|dpo|legal|dmca|copyright|unsubscribe|billing|invoices?|fatura|webmaster|hostmaster)(?:[._+-]|$)/;
const sampleMailbox = /^(?:you|your|user|username|name|firstname|lastname|email|mail|example|test|demo|foo|bar|(?:jane|john|joe)(?:[._-]?(?:doe|smith))?|someone|somebody)(?:[._+-]?\d*|[._+-].*name.*)$/;

export function businessAddress(value: string): string | null {
  const address = value.trim().toLowerCase();
  if (address.length > 254 || address.match(addressPattern)?.[0] !== address || address.includes("..")) return null;
  const domain = address.slice(address.indexOf("@") + 1);
  return freeMail.has(domain) ? null : address;
}

const mailboxNames: [RegExp, string][] = [
  [/^(?:careers?|jobs?|hiring|recruit(?:ing|ment|er)?|talent|people|hr|ik|insankaynaklari|kariyer|basvuru|work|join|apply|cv)(?:[._+@-]|$)/, "Hiring team"],
  [/^(?:info|hello|hi|contact|hey|team|office|iletisim|bilgi|merhaba|general|mail|kontakt)(?:[._+@-]|$)/, "General inbox"],
  [/^(?:support|help|destek|yardim|service|customer|care|success)(?:[._+@-]|$)/, "Support team"],
  [/^(?:press|media|pr|basin|marketing|sales|satis|partners?|partnerships?|investors?|ir)(?:[._+@-]|$)/, "Press and business team"],
];
export function mailboxName(address: string): string | null {
  return mailboxNames.find(([pattern]) => pattern.test(address))?.[1] ?? null;
}

/**
 * Addresses the company itself prints for visitors, on its own domain. Docs and
 * blog pages are left out: addresses there are usually samples or guest authors.
 */
export function officialContacts(pages: { url: string; kind: PageKind; text: PageText }[], host: string): FoundContact[] {
  const allowed = onCompanyHost(host);
  const found = new Map<string, FoundContact>();
  const order: PageKind[] = ["careers", "contact", "about", "home", "product"];
  for (const kind of order) {
    for (const page of pages.filter((item) => item.kind === kind)) {
      const linked = page.text.mailLinks.flatMap((link) => {
        try { return decodeURIComponent(link.slice("mailto:".length).split("?")[0]!).split(","); } catch { return []; }
      });
      for (const raw of [...linked, ...page.text.visibleText.match(addressPattern) ?? []]) {
        const email = businessAddress(raw);
        if (!email || found.has(email)) continue;
        const [local, domain] = email.split("@") as [string, string];
        if (!allowed(domain) || unsuitable.test(local) || sampleMailbox.test(foldWords(local))) continue;
        found.set(email, {
          // A personal mailbox keeps the name the company printed in it.
          name: mailboxName(email) ?? local.split(/[._-]+/).filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" "),
          title: null, email, source: "company_official", sourceUrl: page.url, confidence: 1,
        });
      }
    }
  }
  return [...found.values()].slice(0, 12);
}
