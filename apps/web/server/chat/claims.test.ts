import { describe, expect, it } from "vitest";

import { doubtsIn, withoutDoubts, type Evidence } from "./claims";

const with_ = (done: string[] = [], text = "", earlier: string[] = []): Evidence => ({ done, earlier, text });
const why = (reply: string, evidence = with_()) => doubtsIn(reply, evidence).map((doubt) => doubt.why);

describe("claims in an answer", () => {
  it.each([
    "I've sent the email to Deniz.", "I submitted your application.", "Done, I saved it.", "Saved to your list.", "Done. Sent it!", "I have now deleted your account.", "I've already applied to the job for you.",
    "Your application has been submitted.", "The campaign is paused.", "I checked your campaigns.", "I've booked the interview for Tuesday.", "I've updated your phone number.",
    "İşi kaydettim.", "E-postayı gönderdim.", "Başvurunuz gönderildi.", "Kampanya silindi.", "Tercihini not ettim.", "Senin için başvurdum.",
  ])("finds what nothing supports: %s", (reply) => expect(why(reply)).toEqual(["action"]));

  it.each(["I'll remind you on Friday.", "I will let you know when they reply.", "I will tell you when it is submitted.", "I'll keep an eye on new jobs.", "I'll send it tomorrow.", "Cuma günü hatırlatırım.", "Yeni ilan çıkınca haber vereceğim."])("finds a promise: %s", (reply) => {
    expect(why(reply, with_(["show_status"]))).toEqual(["promise"]);
  });

  it.each([
    "Nothing was sent.", "I have not saved anything.", "It is only sent after you approve it.", "I can't submit it for you.", "Once it is submitted, you will see it here.", "No email was sent, and nothing was changed.",
    "Do you want it saved?", "The service is written in Go and was built by a small team.", "You can save it with the button.", "Hiçbir şey gönderilmedi.", "Bunu kaydetmedim.", "Onayladığında gönderilir.", "Şirket 2012'de kuruldu.",
    "The card says “I sent it yesterday”.", "Here is a short note:\n\nHi Deniz,\n\nI applied for the backend role. I built a job queue.", "> I sent my CV last week.",
    "Set it in Settings.", "They applied for funding.",
  ])("leaves a true or neutral sentence alone: %s", (reply) => expect(why(reply)).toEqual([]));

  it("accepts what a tool did, now or earlier", () => {
    expect(why("I saved it.", with_(["mark_job"]))).toEqual([]);
    expect(why("I saved it.", with_(["read_job"]))).toEqual(["action"]);
    expect(why("I saved it.", with_([], "", ["mark_job"]))).toEqual(["action"]);
    expect(why("Yes, I saved it earlier.", with_([], "", ["mark_job"]))).toEqual([]);
    expect(why("Your application was submitted on Monday.", with_(["show_status"]))).toEqual([]);
    expect(why("I submitted your application.", with_(["show_status", "request_submission"]))).toEqual(["action"]);
    expect(why("Your CV is saved.", with_(["read_profile"]))).toEqual([]);
    expect(why("Kampanyayı durdurdum.", with_(["pause_campaign"]))).toEqual([]);
  });

  it("accepts a length of time only when a tool result has it", () => {
    const profile = with_(["read_profile"], "since July 2024: 2 years 5 months so far. You need five years of experience.");
    for (const wrong of ["You have worked there for about a year and a half.", "Orada yaklaşık bir buçuk yıldır çalışıyorsun.", "You have 3 years of Python.", "That is 29 months."]) expect(why(wrong, profile)).toEqual(["length"]);
    for (const right of ["You have been there for 2 years and 5 months.", "About two and a half years.", "They ask for 5+ years.", "5 yıllık deneyim istiyorlar.", "It pays 50,000 a year."]) expect(why(right, profile)).toEqual([]);
    expect(why("People often stay for three years.")).toEqual([]);
  });

  it("does not let the answer guess who is a man or a woman", () => {
    expect(why("You could write to her first.", with_(["read_research"], "Deniz Example, Engineering Manager"))).toEqual(["pronoun"]);
    expect(why("You could write to her first.", with_(["read_research"], "She leads the team."))).toEqual([]);
    expect(why("Her iki iş de İstanbul'da.", with_(["search_jobs"]))).toEqual([]);
  });

  it("removes only the wrong sentences, and never leaves an empty answer", () => {
    expect(withoutDoubts("Deniz leads the team. I've sent the email.\n\n- Next, check the draft.", with_(), "en")).toBe("Deniz leads the team.\n\n- Next, check the draft.");
    expect(withoutDoubts("E-postayı gönderdim.", with_(), "tr")).toBe("Bunu yapamadım ve hiçbir şey değişmedi.");
    expect(withoutDoubts("Sent it!", with_(["read_campaign"]), "en")).toBe("The result is shown above.");
    expect(withoutDoubts("Three years.", with_(["read_profile"]), "en")).toBe("I could not confirm that.");
    const fine = "Two jobs fit.\n\nThe first one is remote.";
    expect(withoutDoubts(fine, with_(["search_jobs"]), "en")).toBe(fine);
  });
});
