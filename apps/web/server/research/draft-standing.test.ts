import { describe, expect, it } from "vitest";

import { messageStatus } from "../db/schema";
import { messageStanding } from "./research";

describe("where a written email is now", () => {
  it.each([
    ["draft", "in_campaign"], ["waiting_approval", "in_campaign"], ["queued", "planned"], ["sending", "sending"], ["sent", "sent"],
    ["outcome_unknown", "unconfirmed"], ["failed", "not_sent"], ["skipped", "not_sent"], ["cancelled", "not_sent"],
  ] as const)("%s: %s", (status, expected) => expect(messageStanding({ status, bouncedAt: null })).toBe(expected));

  it("knows every status of a message, and says when an email came back", () => {
    for (const status of messageStatus.enumValues) expect(messageStanding({ status, bouncedAt: null }), status).toBeTruthy();
    expect(messageStanding({ status: "sent", bouncedAt: new Date() })).toBe("returned");
  });
});
