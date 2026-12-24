import { z } from "zod";

import { statusTag } from "../../../app/account/applications/status-text";
import { campaignStatus } from "../../../app/account/campaigns/words";
import { readActivity } from "../../account/activity";
import { readAttention } from "../attention";
import { count, defineTool, replyNote, short } from "./tool";

export const showStatus = defineTool({
  name: "show_status",
  description: "List what needs the person now, and their recent applications, campaigns and company research with ids. Use it for \"what is going on\", and always when they name a company, person or campaign, to see whether Karera already has a record of it.",
  input: z.object({}).strict(),
  repeatable: true,
  running: () => "Checking what is going on",
  async run({ db, userId, caller }) {
    const items = await readAttention(db, userId);
    const applications = await caller.application.list();
    const campaigns = await caller.campaign.list();
    const research = await caller.outreach.list();
    return {
      label: `${items.length ? `${count(items.length, "thing")} ${items.length === 1 ? "needs" : "need"} you` : "Nothing needs you right now"}. ${count(applications.length, "application")}, ${count(campaigns.length, "campaign")}`,
      output: {
        needs_the_person: items.map(({ kind, id, title, detail }) => ({ kind, id, title: short(title, 160), detail })),
        applications: applications.slice(0, 15).map((item) => ({ application_id: item.id, job: `${short(item.title)} at ${short(item.company)}`, status: statusTag(item).text, submitted_at: item.submittedAt })),
        campaigns: campaigns.slice(0, 15).map((item) => ({ campaign_id: item.id, name: short(item.name), status: campaignStatus(item.status).label,
          people: item.people, emails_sent: item.sent, follow_ups_still_planned: item.status === "draft" || item.status === "waiting_approval" ? 0 : item.waiting, people_who_replied: item.replied, not_sent: item.notSent, came_back: item.bounced, not_confirmed: item.unknown })),
        ...(campaigns.some(({ replied }) => replied) ? { about_replies: replyNote } : {}),
        company_research: research.map(({ id, title, roleTitle, status }) => ({ research_id: id, company: short(title), role: roleTitle, status })),
      },
      shown: items.length ? { card: { type: "attention", items: items.slice(0, 10) } } : {},
    };
  },
});

/** The person sees addresses on screen. The model never needs one. */
const withoutAddresses = (text: string) => text.replace(/\s*\([^\s()]+@[^\s()]+\)/g, "").replace(/[^\s()<>]+@[^\s()<>]+/g, "an address");

export const showActivity = defineTool({
  name: "show_activity",
  description: "List what Karera and the person did recently, newest first, including what was sent and who replied.",
  input: z.object({ only_sent: z.boolean().optional().describe("true for only the emails and applications that left Karera.") }).strict(),
  repeatable: true,
  running: () => "Reading your activity",
  async run({ db, userId }, { only_sent = false }) {
    const { items } = await readActivity(db, userId, { filter: only_sent ? "left" : "all", limit: 10 });
    // Always told apart: a list of what was sent holds no replies, and that must not read as "nobody replied".
    const { items: replies } = await readActivity(db, userId, { filter: "replies", limit: 10 });
    return {
      label: items.length ? `Found the last ${count(items.length, "event")}` : only_sent ? "Nothing has left Karera yet" : "Nothing has happened yet",
      output: { events: items.map(({ at, text, detail, left }) => ({ at, text: withoutAddresses(text), detail: detail && withoutAddresses(detail), left_karera: left })),
        replies: replies.length ? replies.map(({ at, text }) => ({ at, text: withoutAddresses(text) })) : "none recorded", about_replies: replyNote },
      shown: items.length ? { card: { type: "activity", items: items.map(({ id, at, text, href, left }) => ({ id, at, text, href, left: left !== "no" })) } } : {},
    };
  },
});
