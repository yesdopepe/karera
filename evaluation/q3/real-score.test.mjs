import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreRealForms } from "./real-score.mjs";

const load = (filename) => JSON.parse(readFileSync(new URL(filename, import.meta.url), "utf8"));
const corpus = [load("real-corpus-greenhouse.json"), load("real-corpus-lever.json")];
const baseline = load("real-baseline-greenhouse.json");

test("the independent manifest freezes 15 public form observations and their required denominators", () => {
  const p = scoreRealForms(corpus, []).providers;
  assert.equal(p.greenhouse.observed, 8);
  assert.equal(p.greenhouse.knownRequiredInventory, 76);
  assert.equal(p.lever.observed, 7);
  assert.equal(p.lever.knownRequiredInventory, 54);
  assert.equal(p.lever.conditionalOrUnknownInventory, 6);
  assert.equal(p.lever.requiredCorrectPct, null);
});
test("frozen Greenhouse replay separates detection, correct answers and safe manual decisions", () => {
  const report = scoreRealForms(corpus, [baseline]);
  assert.equal(report.providers.greenhouse.replayed, 8);
  assert.equal(report.providers.greenhouse.detectedRequired, 76);
  assert.equal(report.providers.greenhouse.correctRequired, 30);
  assert.equal(report.providers.greenhouse.requiredCorrectPct, 39.47);
  assert.equal(report.providers.greenhouse.correctManualRequired, 46);
  assert.equal(report.providers.greenhouse.unsafeSuggestions, 0);
  assert.equal(report.providers.lever.unscored, 7);
  assert.equal(report.providers.lever.requiredCorrectPct, null);
  assert.equal(report.completeReplay, false);
  assert.equal(report.officialQ3Pass, null);
});
test("unknown, duplicate, drifted or mislabeled groups cannot be treated as correct fills", () => {
  const bad = structuredClone(baseline);
  bad.forms[0].groups.push({ ...bad.forms[0].groups[0] });
  assert.throws(() => scoreRealForms(corpus, [bad]), /duplicate/u);

  const drift = structuredClone(baseline);
  drift.forms[0].sourceSha256 = "a".repeat(64);
  const p = scoreRealForms(corpus, [drift]).providers.greenhouse;
  assert.equal(p.sourceDrift, 1);
  assert.equal(p.replayed, 7);
  assert.equal(p.knownRequiredInventory, 76);
  assert.equal(p.allRequired, 67);

  const mislabel = structuredClone(baseline);
  mislabel.forms[0].groups[0].label = "A different field";
  const v = scoreRealForms(corpus, [mislabel]).providers.greenhouse;
  assert.equal(v.missedRequired, 1);
  assert.equal(v.correctRequired, 29);
  assert.equal(v.unsafeSuggestions, 1);

  const manual = structuredClone(baseline);
  manual.forms[0].groups.find((q) => q.requiredness === "required" && q.value === null).value = "invented";
  assert.equal(scoreRealForms(corpus, [manual]).providers.greenhouse.unsafeSuggestions, 1);
});


test("the combined replay detects 130 known required groups and measures 55 exact previews", () => {
  const report = scoreRealForms(corpus, [load("real-replay-both.json")]);
  assert.equal(report.completeReplay, true);
  assert.equal(report.officialQ3Pass, null);
  const { greenhouse, lever } = report.providers;
  assert.deepEqual([greenhouse.detectedRequired, lever.detectedRequired], [76, 54]);
  assert.deepEqual([greenhouse.correctRequired, lever.correctRequired], [30, 25]);
  assert.deepEqual([greenhouse.goldFillableRequired, lever.goldFillableRequired], [30, 25]);
  assert.equal(greenhouse.correctManualRequired + lever.correctManualRequired, 75);
  assert.equal(greenhouse.unsafeSuggestions + lever.unsafeSuggestions, 0);
});

test("a wrong prepared value on a correctly detected field is unsafe", () => {
  const changed = structuredClone(baseline);
  const name = changed.forms[0].groups.find((q) => /^first name$/iu.test(q.label));
  assert.ok(name?.value);
  name.value = "Different synthetic first name";
  const result = scoreRealForms(corpus, [changed]).providers.greenhouse;
  assert.equal(result.detectedRequired, 76);
  assert.equal(result.correctRequired, 29);
  assert.equal(result.unsafeSuggestions, 1);
});
