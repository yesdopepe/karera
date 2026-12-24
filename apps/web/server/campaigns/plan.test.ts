import { describe, expect, it } from "vitest";

import { defaultFollowUp, defaultFollowUps, languageHint, languageOf, optOutLine } from "./contract";
import { deliveryPolicy } from "./eligibility";
import { campaignHash, firstEmailTime, payloadFromRows, planCampaign, withOptOut, type PlanSettings } from "./plan";

const settings: PlanSettings = {
  campaignId: "c", sender: "sender@example.com", senderName: "Synthetic Candidate", dailyLimit: 2, followUpEnabled: true,
  config: { steps: [{ delayDays: 3, body: "Hello {name}" }], startAt: null },
};
const drafts = [{ contactId: "p1", recipient: "a@example.com", name: "Ada", subject: "Role", body: "Hello" }, { contactId: "p2", recipient: "b@example.com", name: "Ben", subject: "Re: Role", body: "Hello" }];
const plan = planCampaign(settings, drafts);

describe("campaign plan", () => {
  it("contains the final text of every email, with one opt-out line each", () => {
    expect(plan.emails).toHaveLength(4);
    for (const { body } of plan.emails) expect(body.split(optOutLine)).toHaveLength(2);
    expect(withOptOut(withOptOut("Hello"))).toBe(withOptOut("Hello"));
    expect(plan.emails[1]).toMatchObject({ subject: "Re: Role", delayDays: 3 });
    expect(plan.emails[1]?.body).toMatch(/^Hello Ada\n/);
    expect(plan.emails[3]?.subject).toBe("Re: Role");
  });

  it("ends a Turkish email in Turkish, and is not misled by a Turkish name", () => {
    const [first, reminder] = planCampaign({ ...settings, config: { steps: [defaultFollowUps.tr], startAt: null } }, [{ ...drafts[0]!, body: "Merhaba Deniz,\n\nEkibiniz için bir sorum var.\n\nSaygılarımla,\nAda" }]).emails;
    for (const email of [first, reminder]) {
      expect(email?.body).toContain("Size bir daha yazmam.");
      expect(email?.body).not.toContain(optOutLine);
      expect(withOptOut(email!.body)).toBe(email!.body);
    }
    expect(languageOf("Hello Ayşe Işık,\n\nI have a question for the team in Beşiktaş.")).toBe("en");
  });

  it.each([
    ["Evet, acme.com sitesini oku", "tr"], ["Acme Robotics'e yazmak istiyorum", "tr"], ["Trendyol'a yaz", "tr"], ["Getir’e yaz", "tr"],
    ["Yes, read acme.com", "en"], ["Write to someone at Trendyol", "en"], ["Trendyol", null], ["acme.com", null], ["https://acme.de/jobs", null], ["acme.me", null], ["ada@acme.at", null], ["Read acme.de for me", "en"],
  ])("reads the language of the short message %s", (text, language) => {
    expect(languageHint(text)).toBe(language);
  });

  it("gives the same approval for the stored rows in any order", () => {
    expect(campaignHash(payloadFromRows(settings, [...plan.emails].reverse()))).toBe(campaignHash(plan));
  });

  it.each<[string, () => string]>([
    ["sender", () => campaignHash(planCampaign({ ...settings, sender: "other@example.com" }, drafts))],
    ["sender name", () => campaignHash(planCampaign({ ...settings, senderName: "Someone else" }, drafts))],
    ["daily limit", () => campaignHash(planCampaign({ ...settings, dailyLimit: 3 }, drafts))],
    ["start", () => campaignHash(planCampaign({ ...settings, config: { ...settings.config, startAt: "2026-12-25T09:00:00.000Z" } }, drafts))],
    ["follow-up delay", () => campaignHash(planCampaign({ ...settings, config: { ...settings.config, steps: [{ delayDays: 4, body: "Hello {name}" }] } }, drafts))],
    ["follow-up text", () => campaignHash(planCampaign({ ...settings, config: { ...settings.config, steps: [defaultFollowUp] } }, drafts))],
    ["follow-ups off", () => campaignHash(planCampaign({ ...settings, followUpEnabled: false }, drafts))],
    ["a recipient", () => campaignHash(planCampaign(settings, [{ ...drafts[0]!, recipient: "c@example.com" }, drafts[1]!]))],
    ["one body", () => campaignHash(planCampaign(settings, [{ ...drafts[0]!, body: "Hello." }, drafts[1]!]))],
    ["one subject", () => campaignHash(planCampaign(settings, [{ ...drafts[0]!, subject: "Role " }, drafts[1]!]))],
  ])("needs a new approval after a change to the %s", (_name, changed) => {
    expect(changed()).not.toBe(campaignHash(plan));
  });

  it("spreads first emails over days once the limit is reached", () => {
    const start = new Date("2026-12-24T09:00:00Z");
    expect([0, 1, 2].map((index) => firstEmailTime(index, 2, start).toISOString())).toEqual(["2026-12-24T09:00:00.000Z", "2026-12-24T09:01:00.000Z", "2026-12-25T09:00:00.000Z"]);
  });

  it("stays on the test addresses unless delivery is exactly live", () => {
    for (const value of [undefined, "", "LIVE", "true", "allowlist"]) expect(deliveryPolicy({ KARERA_DELIVERY_MODE: value }).mode).toBe("allowlist");
    expect(deliveryPolicy({ KARERA_DELIVERY_MODE: "live" }).mode).toBe("live");
    expect([...deliveryPolicy({ DEMO_ALLOWED_RECIPIENTS: " A@example.com, b@example.com " }).allowed]).toEqual(["a@example.com", "b@example.com"]);
  });
});
