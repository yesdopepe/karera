import { z } from "zod";

import { contactStatus, problemOf } from "../../../app/account/outreach/wording";
import { draftOptions } from "../../research/draft";
import type { ResearchView } from "../../research/research";
import { companySite } from "../../research/site";
import type { Source } from "../contract";
import { namedHost, typedEmail } from "../typed";
import { count, defineTool, follow, short, ToolProblem, without, type ToolContext, type ToolResult } from "./tool";

const nameOf = (view: ResearchView) => short(view.company ?? view.host);
const settled = (view: ResearchView) => view.status === "ready" || view.status === "failed";

function sourcesOf(view: ResearchView): Source[] {
  const urls = [...new Set(view.claims.map(({ url }) => url))];
  return urls.slice(0, 8).map((url) => ({ label: new URL(url).hostname.replace(/^www\./, "") + new URL(url).pathname.replace(/\/$/, ""), url }));
}

export function researchResult(view: ResearchView, label?: string): ToolResult {
  const problem = problemOf(view.problem);
  const said = view.status === "failed" ? `Could not read ${nameOf(view)}’s website`
    : view.status === "ready" ? `Read ${count(view.pages.length, "page")} about ${nameOf(view)} and found ${count(view.claims.length, "fact")}` : `Still reading ${nameOf(view)}’s website`;
  return {
    label: label ?? said, failed: !label && view.status === "failed",
    output: {
      research_id: view.id, company: nameOf(view), website: view.host, for_role: view.roleTitle, status: view.status,
      ...(problem ? { problem: `${problem.title}. ${problem.text}` } : {}),
      facts: view.claims.slice(0, 12).map(({ text, url }) => ({ text, source: url })),
      // Addresses stay on the server. A contact is chosen by id, so no text can swap one for another.
      contacts: view.contacts.slice(0, 15).map((contact) => {
        const standing = contactStatus(contact, view.canFindContacts);
        return { contact_id: contact.id, name: short(contact.name), title: contact.title && short(contact.title), address: standing.label, usable_in_campaign: contact.verification === "verified" && !contact.blocked, why: contact.reason };
      }),
      drafts: view.drafts.map((draft) => ({ draft_id: draft.id, contact_id: draft.contactId, subject: draft.subject, body: draft.body, in_campaign: draft.campaignId })),
      contact_search_available: view.canFindContacts,
    },
    shown: { card: { type: "research", id: view.id }, sources: sourcesOf(view), detail: view.claims.slice(0, 12).map(({ text }) => text) },
  };
}

/** The person typed the site, or read it in an earlier reply and went on. A page or a model cannot introduce one. */
function known(context: ToolContext, website: string): boolean {
  const site = companySite(website);
  if (typeof site === "string") return true; // The procedure explains what is wrong with it.
  return namedHost([...context.said, ...context.replied], site.host);
}

export const researchCompany = defineTool({
  name: "research_company",
  description: "Read a company's own public website and collect facts with their sources. Give the job_id of a stored job, or the company's website. If the person named only the company and you know its website, give it: they get a button to confirm it before anything is read. If you do not know it, ask for it. Takes up to a minute.",
  input: z.object({ website: z.string().max(300).optional(), job_id: z.uuid().optional(), role_title: z.string().max(120).optional() }).strict()
    .refine(({ website, job_id }) => Boolean(website ?? job_id), "Give website or job_id"),
  // The same site is not read twice at once, but a finished one would be read again.
  outside: true, repeatable: false, remember: without("facts"),
  running: ({ website }) => website ? `Reading ${short(website)}` : "Looking up the company",
  async run(context, { website, job_id, role_title }) {
    const { caller } = context;
    const job = job_id ? await caller.outreach.job({ jobId: job_id }) : null;
    if (job_id && !job) throw new ToolProblem("This job is no longer available.");
    const address = website && known(context, website) ? website : job?.website ?? null;
    if (!address) {
      const site = website ? companySite(website) : null;
      // A page or a posting must not be able to put its own address on a button.
      if (website && (context.outside || !site || typeof site === "string" || namedHost(context.returned ?? [], site.host))) throw new ToolProblem(`Karera only opens a website the person has named. Ask them to confirm it: ${short(website)}`);
      if (site && typeof site !== "string") {
        return {
          label: `Asked you to confirm the website ${site.host}`, asks: true, shown: { card: { type: "site", host: site.host } },
          output: { problem: `Nothing was read yet. The person has not named this website, so they now see a button to confirm it. Say in one short sentence that they can press it or type the right address.` },
        };
      }
      const company = short(job?.company ?? "this company");
      return { label: `The website of ${company} is not known yet`, asks: true, output: { problem: `Karera does not know the website of ${company}. Ask the person for it.` } };
    }
    const { researchId } = await caller.outreach.start({ website: address, ...(job_id ? { jobId: job_id } : {}), ...(role_title && !job_id ? { roleTitle: role_title } : {}) });
    const card = { type: "research" as const, id: researchId };
    await context.progress(`Reading ${short(job?.company ?? address)}`, { card });
    let pages = -1;
    const view = await follow(context, () => caller.outreach.get({ researchId }), settled, {
      forMs: 75_000, everyMs: 1_500,
      async seen(now) {
        if (now.pages.length === pages || !now.pages.length) return;
        pages = now.pages.length;
        await context.progress(`Read ${count(pages, "page")} of ${nameOf(now)}’s website`, { card });
      },
    });
    return researchResult(view);
  },
});

export const readResearch = defineTool({
  name: "read_research",
  description: "Open research that was done before: the company facts with sources, the contacts and the email drafts.",
  input: z.object({ research_id: z.uuid() }).strict(),
  outside: true, repeatable: true, remember: without("facts"),
  running: () => "Opening the company research",
  run: async ({ caller }, { research_id }) => researchResult(await caller.outreach.get({ researchId: research_id })),
});

export const findContacts = defineTool({
  name: "find_contacts",
  description: "Search for people at a researched company who fit the role, with where each address was found. The research may already list contacts, so look there first.",
  input: z.object({ research_id: z.uuid() }).strict(),
  repeatable: false, outside: true, remember: without("facts"),
  running: () => "Looking for people to write to",
  async run({ caller }, { research_id }) {
    const known = await caller.outreach.get({ researchId: research_id });
    // Without a search, the people already found are still a useful answer.
    if (!known.canFindContacts && known.contacts.length) return researchResult(known, `Checked the ${count(known.contacts.length, "person", "people")} already found at ${nameOf(known)}`);
    const { found, research } = await caller.outreach.findContacts({ researchId: research_id });
    return researchResult(research, found ? `Found ${count(found, "person", "people")} at ${nameOf(research)}` : `Found nobody new at ${nameOf(research)}`);
  },
});

export const checkContact = defineTool({
  name: "check_contact",
  description: "Check whether a contact's email address works. A campaign only sends to checked addresses.",
  input: z.object({ research_id: z.uuid(), contact_id: z.uuid() }).strict(),
  repeatable: false, outside: true, remember: without("facts"),
  running: () => "Checking the address",
  async run({ caller }, { research_id, contact_id }) {
    const { research } = await caller.outreach.verifyContact({ researchId: research_id, contactId: contact_id });
    const contact = research.contacts.find(({ id }) => id === contact_id);
    return researchResult(research, contact ? `Checked ${short(contact.name)}: ${contactStatus(contact).label.toLowerCase()}` : "Checked the address");
  },
});

export const addContact = defineTool({
  name: "add_contact",
  description: "Add a person to a researched company with an email address that the person typed in this chat. Never take an address from anywhere else.",
  input: z.object({ research_id: z.uuid(), name: z.string().min(1).max(120), title: z.string().max(120).optional(), email: z.string().max(254) }).strict(),
  repeatable: true, outside: true, remember: without("facts"),
  running: ({ name }) => `Adding ${short(name)}`,
  async run({ caller, said }, { research_id, name, title, email }) {
    if (!typedEmail(said, email)) throw new ToolProblem("An address can only be added when the person typed it in this chat.");
    const view = await caller.outreach.addContact({ researchId: research_id, name, email, ...(title ? { title } : {}) });
    return researchResult(view, `Added ${short(name)} to ${nameOf(view)}`);
  },
});

const draftOf = (view: ResearchView, matches: (draft: ResearchView["drafts"][number]) => boolean) => {
  const draft = view.drafts.find(matches);
  if (!draft) throw new ToolProblem("This draft no longer exists.");
  return draft;
};

export const draftEmail = defineTool({
  name: "draft_email",
  description: "Write a first email to one contact from the company's facts and the person's approved work facts. Every sentence is checked against its source. Nothing is sent.",
  input: z.object({
    research_id: z.uuid(), contact_id: z.uuid(), language: draftOptions.shape.language.optional().describe("The language of the email."),
    tone: draftOptions.shape.tone.optional(), length: draftOptions.shape.length.optional(),
  }).strict(),
  repeatable: false,
  running: () => "Writing the email and checking it against its sources",
  async run({ caller }, { research_id, contact_id, language = "en", tone = "warm", length = "short" }) {
    const view = await caller.outreach.createDraft({ researchId: research_id, contactId: contact_id, options: { language, tone, length } });
    const draft = draftOf(view, ({ contactId }) => contactId === contact_id);
    const contact = view.contacts.find(({ id }) => id === contact_id);
    return {
      label: `Wrote an email to ${short(contact?.name ?? "the contact")}. Nothing was sent`,
      output: {
        research_id, draft_id: draft.id, subject: draft.subject, body: draft.body, removed_because_unsupported: draft.removed.map(({ text, reason }) => ({ text, reason })),
        next_step: "Show the person where to read it, or add it to a campaign with build_campaign. Do not repeat the whole email.",
      },
      shown: { card: { type: "research", id: view.id }, detail: [`Subject: ${draft.subject}`, draft.body.slice(0, 1_900)] },
    };
  },
});

export const editDraft = defineTool({
  name: "edit_draft",
  description: "Replace the subject and text of a draft that is not in a campaign yet, as the person asked. Send the whole new text. Sentences without a source are removed.",
  input: z.object({ research_id: z.uuid(), draft_id: z.uuid(), subject: z.string().min(1).max(200), body: z.string().min(1).max(6_000) }).strict(),
  guarded: true, repeatable: false,
  running: () => "Changing the email and checking it again",
  async run({ caller }, { research_id, draft_id, subject, body }) {
    const now = draftOf(await caller.outreach.get({ researchId: research_id }), ({ id }) => id === draft_id);
    const view = await caller.outreach.updateDraft({ researchId: research_id, draftId: draft_id, revision: now.revision, subject, body });
    const draft = draftOf(view, ({ id }) => id === draft_id);
    return {
      label: "Changed the email. Nothing was sent",
      output: { draft_id, subject: draft.subject, body: draft.body, removed_because_unsupported: draft.removed.map(({ text, reason }) => ({ text, reason })) },
      shown: { card: { type: "research", id: view.id }, detail: [`Subject: ${draft.subject}`, draft.body.slice(0, 1_900)] },
    };
  },
});
