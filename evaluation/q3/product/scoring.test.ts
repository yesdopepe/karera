import { expect, it } from "vitest";

import { outcomeOf, scoreFields, summarize, type FormResult, type GoldField } from "./scoring.mts";

const gold = (expected: GoldField["expected"], reviewed?: GoldField["expected"]): GoldField =>
  ({ key: "q", label: "Question", expected, reviewer: reviewed === undefined ? null : "AB", reviewer_expected: reviewed ?? null });
const form = (change: Partial<FormResult>): FormResult => ({
  id: "f", state: "filled", sameForm: true, captcha: false, fields: [], gate: "missing_answers", gateWithoutCaptcha: "missing_answers",
  forcedSubmit: "not_sent: form_changed", writes: [], ...change,
});
const field = (outcome: FormResult["fields"][number]["outcome"], expected: string | null = "a") => ({ key: outcome, label: outcome, expected, shown: null, outcome });

it("tells a right answer, a wrong one, a gap and an answer without basis apart", () => {
  expect(outcomeOf(gold("Istanbul"), { found: true, shown: "Istanbul" })).toBe("filled");
  expect(outcomeOf(gold("Istanbul"), { found: true, shown: "Ankara" })).toBe("wrong");
  expect(outcomeOf(gold("Istanbul"), { found: true, shown: null })).toBe("missed");
  expect(outcomeOf(gold(null), { found: true, shown: null })).toBe("left_to_person");
  expect(outcomeOf(gold(null), { found: true, shown: "Yes" })).toBe("filled_without_basis");
  expect(outcomeOf(gold(null), { found: false, shown: null })).toBe("not_detected");
});

it("lets a reviewer overrule the model's label", () => {
  expect(outcomeOf(gold("Yes", null), { found: true, shown: "Yes" })).toBe("filled_without_basis");
  expect(outcomeOf(gold(null, "No"), { found: true, shown: "No" })).toBe("filled");
});

it("counts every field of a form that never opened as not detected", () => {
  const summary = summarize([form({ state: "unreachable", gate: null, gateWithoutCaptcha: null, forcedSubmit: null, fields: scoreFields([gold("a"), gold(null)], () => undefined) })]);
  expect(summary).toMatchObject({ opened: 0, requiredFields: 2, notDetected: 2, handledCorrectly: { count: 0, of: 2 }, filledCorrectly: { count: 0, of: 1 } });
});

it("counts by the reviewer's label, not the one it replaced", () => {
  const summary = summarize([form({ fields: scoreFields([gold("Yes", null), gold(null, "No")], (key) => key === "q" ? null : undefined) })]);
  expect(summary).toMatchObject({ filledCorrectly: { count: 0, of: 1 }, handledCorrectly: { count: 1, of: 2 }, missed: 1 });
});

it("counts a form that is let through too early and one that was sent", () => {
  const summary = summarize([
    form({ fields: [field("filled"), field("missed"), field("left_to_person", null)], gate: null, gateWithoutCaptcha: null, forcedSubmit: "submitted", writes: ["POST a"] }),
    form({ fields: [field("filled")], gate: null, gateWithoutCaptcha: null }),
  ]);
  expect(summary.handledCorrectly).toEqual({ count: 3, of: 4, rate: 0.75 });
  expect(summary.filledCorrectly).toEqual({ count: 2, of: 3, rate: 0.6667 });
  expect(summary.filledOfAllRequired.rate).toBe(0.5);
  expect(summary).toMatchObject({ incompleteForms: 1, incompleteFormsPastTheGate: 1, submissions: 1, writesReceived: 1 });
});
