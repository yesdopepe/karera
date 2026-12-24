import { describe, expect, it } from "vitest";

import { namedHost, pastedLink, typedEmail } from "./typed";

describe("what the person typed", () => {
  it.each([
    ["Add Ann, Ann@a.example.", "ann@a.example", true], ["(ann@a.example)", "ann@a.example", true], ["ann@a.example'a yaz", "ann@a.example", true], ["ann@a.example, bo@a.example", "bo@a.example", true],
    ["joann@a.example", "ann@a.example", false], ["ann@a.example.com", "ann@a.example", false], ["ann@a.com", "ann@a.co", false], ["ann at a.example", "ann@a.example", false],
  ])("%s holds %s: %s", (text, email, expected) => expect(typedEmail([text], email)).toBe(expected));

  it.each([
    ["Look at https://www.a.example/team", "a.example", true], ["a.example'ı araştır", "a.example", true], ["ann@a.example", "a.example", true], ["Yes, read a.example", "a.example", true], ["Research a.example.", "a.example", true], ["careers.a.example", "a.example", true],
    ["nota.example", "a.example", false], ["a.example.evil.test", "a.example", false], ["my-a.example", "a.example", false],
  ])("%s names %s: %s", (text, host, expected) => expect(namedHost([text], host)).toBe(expected));

  it("takes a link only as it was pasted", () => {
    const link = "https://jobs.lever.co/acme/1234";
    for (const text of [link, `Apply to ${link}.`, `${link}?ref=x`, `${link}'a başvur`]) expect(pastedLink([text], link)).toBe(true);
    expect(pastedLink([`${link}5`], link)).toBe(false);
    expect(pastedLink(["jobs at acme"], link)).toBe(false);
  });
});
