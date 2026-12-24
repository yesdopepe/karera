import type { Tone } from "@/app/ui";
import type { ContactView } from "@/server/research/contacts";
import type { ResearchView } from "@/server/research/research";

type Label = { label: string; tone: Tone };

export function researchStatus(status: ResearchView["status"]): Label {
  if (status === "ready") return { label: "Ready", tone: "success" };
  if (status === "failed") return { label: "Not read", tone: "danger" };
  return { label: "Reading", tone: "info" };
}

/** Why a reading failed or is incomplete, and what helps. */
export const researchProblems: Record<string, { title: string; text: string }> = {
  blocked_by_site: { title: "This site does not allow automated reading", text: "Karera respected that and stopped. You can still open the site yourself, or research another company." },
  moved: { title: "This address leads to another website", text: "Open it in your browser, then start again with the address it ends up on." },
  unreachable: { title: "The website did not answer", text: "Check the address, or try again in a few minutes." },
  no_text: { title: "The website had no readable text", text: "Some sites only work inside a browser. Try the company's careers or about address." },
  stopped: { title: "Reading stopped before it was finished", text: "Nothing was lost on your side. Start it again." },
  unexpected: { title: "Something went wrong while reading", text: "Start it again. If it keeps failing, try another company." },
  no_claims: { title: "No clear facts were found", text: "The pages were read, but nothing specific could be confirmed. You can open the sources yourself. A draft needs at least one company fact." },
  claims_limit: { title: "The pages were read, but not checked for facts", text: "You have reached today's limit. Read the company again tomorrow to get facts and a draft." },
  claims_unavailable: { title: "The pages were read, but the facts could not be checked", text: "The writing service did not answer. Read the company again to get facts and a draft." },
};
export const problemOf = (problem: string | null) => problem ? researchProblems[problem] ?? researchProblems.unexpected! : null;

export function contactStatus(contact: Pick<ContactView, "blocked" | "verification" | "verifiedBy">, canCheck = true): Label & { note: string } {
  if (contact.blocked) return { label: "Do not contact", tone: "danger", note: "This address asked not to be contacted, or you blocked it." };
  if (contact.verification === "verified") {
    if (contact.verifiedBy === "test_address") return { label: "Test address", tone: "neutral", note: "The owner of this server listed this address for tests." };
    return contact.verifiedBy === "company_official"
      ? { label: "On the company's site", tone: "success", note: "The company prints this address on its own website." }
      : { label: "Address confirmed", tone: "success", note: "The address was checked and accepts mail." };
  }
  if (contact.verification === "risky") return { label: "Could not be confirmed", tone: "warning", note: "The mail server would not say whether this address exists. It cannot be used in a campaign." };
  if (contact.verification === "invalid") return { label: "Does not work", tone: "danger", note: "Mail to this address would bounce." };
  return { label: "Not checked", tone: "neutral", note: canCheck ? "Check this address before you use it in a campaign."
    : "Karera cannot check addresses on this server yet. A campaign only sends to checked addresses." };
}

/** A link is removed because it is a link, not because its sentence is untrue. */
export function removedReason(removed: { reason: string }[]): string {
  const known: Record<string, string> = {
    link: "Links and email addresses are left out, because Karera cannot check them against a source.",
    placeholder: "Text in brackets looks like a blank that was not filled in.",
    unclear: "A sentence that points back to a removed one is left out with it, because it would no longer make sense.",
  };
  const other = removed.filter(({ reason }) => !known[reason]).length;
  if (other === removed.length) return `Nothing on this page or in your facts supports ${removed.length === 1 ? "it" : "them"}.`;
  const why = Object.entries(known).flatMap(([reason, text]) => removed.some((item) => item.reason === reason) ? [text] : []);
  return [...why, ...(other ? ["Nothing on this page or in your facts supports the rest."] : [])].join(" ");
}

const pageKinds: Record<string, string> = {
  home: "Home", about: "About", product: "Product", careers: "Careers", contact: "Contact", docs: "Documentation", blog: "Blog", job: "Job posting",
};
export const pageKindLabel = (kind: string) => pageKinds[kind] ?? "Page";

export function shortUrl(value: string): string {
  const url = new URL(value);
  return (url.hostname.replace(/^www\./, "") + url.pathname).replace(/\/$/, "");
}

/** How the campaign email to a contact stands. */
export function emailLine(standing: ResearchView["emails"][number]["standing"]): string {
  switch (standing) {
    case "in_campaign": return "An email to them waits for your approval.";
    case "planned": return "An email to them is approved and has not left yet.";
    case "sending": return "An email to them is leaving now.";
    case "sent": return "You wrote to them.";
    case "returned": return "An email to them came back.";
    case "unconfirmed": return "An email to them may have been sent.";
    case "not_sent": return "An earlier email to them was not sent.";
  }
}
