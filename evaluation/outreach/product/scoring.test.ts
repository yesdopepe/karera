import { expect, it } from "vitest";

import { labelledChannelShown, samePage, summarize, type Observation, type Statement } from "./scoring.mts";

const statement = (change: Partial<Statement>): Statement => ({ id: "s", from: "research", text: "t", quotes: ["q"], url: null, quotesInSavedPage: true, model: true, human: null, ...change });
const observation = (change: Partial<Observation>): Observation => ({
  id: "a", company: "Example", role: "Engineer", status: "ready", problem: null, seconds: 1, pagesRead: 1, statements: [], draft: "written",
  draftProblem: null, removedSentences: 0, suggestions: [], wrongQuotes: { judged: 0, rejected: 0 }, humanSuitable: null, ...change,
});
const careers = { kind: "channel" as const, label: "Careers page", url: "https://example.com/en/careers/" };

it("matches the same page and nothing wider", () => {
  expect(samePage("https://www.example.com/careers/#open", "https://example.com/en-us/careers")).toBe(true);
  expect(samePage("https://example.com/careers", "https://example.com/careers/1")).toBe(false);
  expect(samePage("https://example.com/careers", "https://example.org/careers")).toBe(false);
});

it("looks only at the first suggestions of each kind", () => {
  const other = { ...careers, url: "https://example.com/blog" };
  expect(labelledChannelShown(observation({ suggestions: [other, other, careers] }), ["https://example.com/careers"])).toBe(true);
  expect(labelledChannelShown(observation({ suggestions: [other, other, other, careers] }), ["https://example.com/careers"])).toBe(false);
});

it("keeps a person's verdict apart from the model's and never fills a gap with it", () => {
  const { researchStatements, draftStatements, suitableAccordingToPerson } = summarize([observation({
    statements: [statement({}), statement({ model: true, human: false }), statement({ model: null, quotesInSavedPage: false }), statement({ from: "draft", model: false })],
  })], {}, null);
  expect(researchStatements).toEqual({
    statements: 3, quoteFoundInSavedPage: { count: 2, of: 3, rate: 0.6667 },
    supportedAccordingToSecondModel: { count: 2, of: 2, rate: 1 }, supportedAccordingToPerson: { count: 0, of: 1, rate: 0 },
  });
  expect(draftStatements.supportedAccordingToSecondModel.rate).toBe(0);
  expect(suitableAccordingToPerson).toEqual({ count: 0, of: 0, rate: null });
});

it("reports a second first email", () => {
  const faults = (mostPerPerson: number) => summarize([], {}, { passed: 1, total: 1, firstEmails: { people: 2, mostPerPerson } }).firstEmails?.duplicates;
  expect(faults(1)).toBe(false);
  expect(faults(2)).toBe(true);
});
