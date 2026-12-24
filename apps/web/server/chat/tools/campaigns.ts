import { z } from "zod";

import { asJson } from "../../../app/account/campaigns/as-json";
import { blockerText, campaignReason, campaignStatus, emailStatus } from "../../../app/account/campaigns/words";
import { campaignSettingsInput, defaultFollowUp, followUpConfigSchema, maxFollowUps } from "../../campaigns/contract";
import type { CampaignView } from "../../campaigns/view";
import { count, defineTool, replyNote, short, ToolProblem, type ToolContext } from "./tool";

const followUps = z.array(z.object({ delay_days: z.number().int().min(1).max(30).describe("Days after the email before it."),
  body: z.string().min(1).max(4_000).optional().describe("Only when the person wants other words. Left out, the text stays as it is.") }).strict()).max(maxFollowUps);
/** The usual follow-up is English. After a Turkish email it would look like a mistake. */
const turkishFollowUp = { delay_days: defaultFollowUp.delayDays, body: "Merhaba,\n\nBirkaç gün önce size yazmıştım ve e-postamın ulaşıp ulaşmadığını sormak istedim. Bu konuda doğru kişi başka biriyse, bir isim paylaşmanız bana çok yardımcı olur." };
const emailsIn = (view: CampaignView) => ({ first: view.people.length, more: view.people.reduce((sum, person) => sum + person.emails.filter(({ sequence }) => sequence > 0).length, 0) });
const sentIn = (view: CampaignView) => view.people.flatMap(({ emails }) => emails).filter(({ sentAt }) => sentAt).length;
const total = (view: CampaignView) => {
  const { first, more } = emailsIn(view);
  return count(first, "email") + (more ? ` and ${count(more, "follow-up")}` : "");
};
const shownFor = (view: CampaignView) => ({ card: { type: "campaign" as const, id: view.id } });

function standing(view: CampaignView) {
  const reason = campaignReason(view);
  return {
    campaign_id: view.id, name: view.name, status: campaignStatus(view.status).label, ...(reason ? { reason } : {}),
    // The total covers planned emails too, so what has really left is said beside it.
    emails_in_campaign: total(view), already_sent: sentIn(view), send_from: view.sender ? "Gmail is connected" : "Gmail is not connected. The person connects it in Settings before they can approve.",
    follow_ups: view.followUpEnabled ? view.steps.map(({ delayDays, body }) => ({ delay_days: delayDays, body })) : [],
    ...(view.people.some(({ emails }) => emails.some(({ repliedAt }) => repliedAt)) ? { replies: replyNote } : {}),
    daily_limit: view.dailyLimit, starts: view.startAt ?? "when approved",
    people: view.people.slice(0, 20).map((person) => ({
      name: short(person.name), company: short(person.company), message_id: person.messageId,
      ...(person.blocker ? { cannot_be_emailed: blockerText[person.blocker] } : {}),
      emails: person.emails.map((email) => ({
        which: email.sequence ? `follow-up ${email.sequence}` : "first email", status: emailStatus(asJson(email)).label,
        ...(email.sequence === 0 ? { subject: email.subject, body: email.body.slice(0, 1_500) } : {}),
        ...(email.repliedAt ? { replied_at: email.repliedAt } : {}), ...(email.sentAt ? { sent_at: email.sentAt } : {}),
      })),
    })),
  };
}

export const readCampaign = defineTool({
  name: "read_campaign",
  description: "Read one email campaign: every person, what was sent, what is waiting, who replied, and what stops it.",
  input: z.object({ campaign_id: z.uuid() }).strict(),
  repeatable: true,
  running: () => "Checking the campaign",
  async run({ caller }, { campaign_id }) {
    const view = await caller.campaign.get({ campaignId: campaign_id });
    return { label: `Checked the campaign ${short(view.name)}`, output: standing(view), shown: shownFor(view) };
  },
});

async function applySettings({ caller }: ToolContext, view: CampaignView, change: { name?: string; daily_limit?: number; start_at?: string | null; follow_ups?: z.infer<typeof followUps> }) {
  // A new delay alone must not cost the person the text they have.
  const steps = change.follow_ups?.length ? change.follow_ups.map(({ delay_days, body }, index) => ({ delayDays: delay_days, body: body ?? view.steps[index]?.body ?? defaultFollowUp.body })) : view.steps;
  return caller.campaign.updateSettings(campaignSettingsInput.parse({
    campaignId: view.id, name: change.name ?? view.name, dailyLimit: change.daily_limit ?? view.dailyLimit,
    followUpEnabled: change.follow_ups ? change.follow_ups.length > 0 : view.followUpEnabled, steps, startAt: change.start_at === undefined ? view.startAt : change.start_at,
  }));
}

export const buildCampaign = defineTool({
  name: "build_campaign",
  description: "Put one or more email drafts into a new campaign, or into a campaign that is still a draft. Give a name to start a new campaign. Give campaign_id only when the person named that campaign or is already working on it. A new campaign has one follow-up after five days; pass follow_ups to change that, or an empty list for none. Nothing is sent.",
  input: z.object({
    drafts: z.array(z.object({ research_id: z.uuid(), draft_id: z.uuid() }).strict()).min(1).max(20),
    name: z.string().min(1).max(120).optional().describe("For a new campaign. The usual choice."), campaign_id: z.uuid().optional().describe("Only to add to a campaign the person asked to add to."), follow_ups: followUps.optional(),
  }).strict().refine(({ name, campaign_id }) => Boolean(name) !== Boolean(campaign_id), "Give a name for a new campaign, or the campaign_id of a draft"),
  repeatable: false,
  running: ({ drafts }) => `Adding ${count(drafts.length, "email")} to the campaign`,
  async run(context, { drafts, name, campaign_id, follow_ups }) {
    const { caller } = context;
    let id = campaign_id ?? null;
    const notAdded: string[] = [];
    const languages = new Set<string>();
    for (const { research_id, draft_id } of drafts) {
      const research = await caller.outreach.get({ researchId: research_id });
      const draft = research.drafts.find((item) => item.id === draft_id);
      if (!draft) { notAdded.push("One draft no longer exists."); continue; }
      try {
        const saved = await caller.outreach.saveDraft({ researchId: research_id, draftId: draft_id, revision: draft.revision, campaign: id ? { id } : { name: name ?? "Outreach" } });
        id ??= saved.campaignId;
        languages.add(draft.language);
      } catch (error) {
        // The first problem ends it when nothing exists yet. Later ones must not hide the emails that were added.
        if (!id) throw error;
        notAdded.push(error instanceof Error ? error.message : "One draft was not added.");
      }
    }
    if (!id) throw new ToolProblem(notAdded[0] ?? "Nothing was added.");
    let view = await caller.campaign.get({ campaignId: id });
    const wanted = follow_ups ?? (!campaign_id && languages.size === 1 && languages.has("tr") ? [turkishFollowUp] : null);
    if (wanted) view = await applySettings(context, view, { follow_ups: wanted });
    return {
      label: `${campaign_id ? "Updated" : "Created"} the campaign ${short(view.name)} with ${total(view)}. Nothing was sent`,
      output: { ...standing(view), created_new_campaign: !campaign_id, not_added: notAdded, next_step: "When the person wants to send it, call request_sending." }, shown: shownFor(view),
    };
  },
});

export const updateCampaign = defineTool({
  name: "update_campaign",
  description: "Change the name, daily limit, start time or follow-ups of a campaign that is still a draft. follow_ups lists every follow-up that should remain, in order; an empty list removes them.",
  input: z.object({
    campaign_id: z.uuid(), name: z.string().min(1).max(120).optional(), daily_limit: z.number().int().min(1).max(50).optional(),
    start_at: followUpConfigSchema.shape.startAt.unwrap().unwrap().optional().describe("ISO time in UTC."), follow_ups: followUps.optional(),
  }).strict(),
  guarded: true, repeatable: true,
  running: () => "Changing the campaign",
  async run(context, { campaign_id, ...change }) {
    const view = await applySettings(context, await context.caller.campaign.get({ campaignId: campaign_id }), change);
    return { label: `Changed the campaign ${short(view.name)}. Nothing was sent`, output: standing(view), shown: shownFor(view) };
  },
});

export const editCampaignEmail = defineTool({
  name: "edit_campaign_email",
  description: "Replace the subject and text of one first email in a campaign that is still a draft, as the person asked. Send the whole new text.",
  input: z.object({ campaign_id: z.uuid(), message_id: z.uuid(), subject: z.string().min(1).max(200), body: z.string().min(1).max(6_000) }).strict(),
  guarded: true, repeatable: true,
  running: () => "Changing the email",
  async run({ caller }, { campaign_id, message_id, subject, body }) {
    const view = await caller.campaign.updateEmail({ campaignId: campaign_id, messageId: message_id, subject, body });
    const person = view.people.find(({ messageId }) => messageId === message_id);
    return { label: `Changed the email to ${short(person?.name ?? "one person")}. Nothing was sent`, output: standing(view), shown: shownFor(view) };
  },
});

export const pauseCampaign = defineTool({
  name: "pause_campaign",
  description: "Stop a running campaign from sending more. Only the person can continue it, with the button in the campaign.",
  input: z.object({ campaign_id: z.uuid() }).strict(),
  guarded: true, repeatable: true,
  running: () => "Pausing the campaign",
  async run({ caller }, { campaign_id }) {
    const view = await caller.campaign.pause({ campaignId: campaign_id });
    return { label: `Paused the campaign ${short(view.name)}`, output: standing(view), shown: shownFor(view) };
  },
});

export const requestSending = defineTool({
  name: "request_sending",
  description: "Ask the person to read every email and follow-up in a campaign and approve sending. You cannot send anything yourself: only their click in the review does. The answer comes back after they decide.",
  input: z.object({ campaign_id: z.uuid() }).strict(),
  repeatable: true,
  running: () => "Getting the emails ready for you to check",
  async run({ caller }, { campaign_id }) {
    const view = await caller.campaign.get({ campaignId: campaign_id });
    if (!view.editable) return { label: `Checked the campaign ${short(view.name)}`, output: { ...standing(view), asked: false }, shown: shownFor(view) };
    return { ask: { kind: "campaign", recordId: view.id, hash: view.hash }, label: `Asked you to check ${total(view)}`, shown: shownFor(view) };
  },
});
