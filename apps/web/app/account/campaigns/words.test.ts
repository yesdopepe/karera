import { describe, expect, it } from "vitest";

import { campaignStopReasons, messageStopReasons, recipientBlockers } from "../../../server/campaigns/contract";

import { approvedCount, blockerText, campaignReason, emailNote, markClaims, safeLink } from "./words";

describe("campaign words", () => {
  it("explains every reason the server can store", () => {
    for (const stopReason of campaignStopReasons) expect(campaignReason({ status: "paused", stopReason }), stopReason).toMatch(/\.$/);
    for (const stopReason of messageStopReasons) {
      expect(emailNote({ status: "cancelled", stopReason, failureCode: null, repliedAt: null, bouncedAt: null }), stopReason).toMatch(/\.$/);
    }
    for (const blocker of recipientBlockers) expect(blockerText[blocker]).toMatch(/\.$/);
  });

  it("never says an unconfirmed email was not sent", () => {
    expect(emailNote({ status: "outcome_unknown", stopReason: null, failureCode: "timeout", repliedAt: null, bouncedAt: null })).toBeNull();
  });

  it("counts everything one approval covers", () => {
    expect(approvedCount(1, 0)).toBe("1 email");
    expect(approvedCount(3, 6)).toBe("3 emails and 6 follow-ups");
  });

  it("marks sentences with a source and changes no character of the email", () => {
    const body = "Hello,\n\nYou use Go. You also hire in Izmir. Regards";
    const parts = markClaims(body, ["You also hire in Izmir.", "You use Go.", "Not in the text."]);
    expect(parts.map(({ text }) => text).join("")).toBe(body);
    expect(parts.filter(({ claim }) => claim !== null)).toEqual([{ text: "You use Go.", claim: 1 }, { text: "You also hire in Izmir.", claim: 0 }]);
    expect(markClaims(body, ["You use Go. You also", "You also hire in Izmir."]).map(({ text }) => text).join("")).toBe(body);
  });

  it("links only to web pages", () => {
    expect(safeLink("https://example.com/team")).toBe("https://example.com/team");
    for (const value of ["javascript:alert(1)", "data:text/html,x", "/relative", "", null]) expect(safeLink(value)).toBeNull();
  });
});
