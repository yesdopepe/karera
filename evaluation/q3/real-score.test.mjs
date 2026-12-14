import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreRealForms } from "./real-score.mjs";
import { auditManualGaps } from "./manual-gap-audit.mjs";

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

test("the historical manual-gap audit reconciles source, replay and approved Gold denominators", () => {
  const replay = load("real-replay-both.json");
  const map = load("manual-topic-labels.v1.json");
  const audit = auditManualGaps(corpus, replay, map);
  assert.equal(audit.allSourceFormsReplayed, true);
  assert.equal(audit.adapterRevision, replay.revision);
  assert.equal(audit.rows.length, 75);
  assert.ok(audit.rows.every((row) => row.replayResult === "left_blank" && !row.approvedGoldValue));
  const { greenhouse, lever } = audit.providers;
  assert.deepEqual(greenhouse.sourceForms, { listed: 8, observed: 8, replayed: 8 });
  assert.deepEqual(lever.sourceForms, { listed: 7, observed: 7, replayed: 7 });
  assert.deepEqual(greenhouse.requiredGroups, { source: 76, replayed: 76, approvedGoldValue: 30,
    noApprovedGoldValue: 46, replayLeftBlank: 46 });
  assert.deepEqual(lever.requiredGroups, { source: 54, replayed: 54, approvedGoldValue: 25,
    noApprovedGoldValue: 29, replayLeftBlank: 29 });
  assert.equal(lever.excludedConditionalOrUnknownSourceGroups, 6);
  assert.deepEqual(Object.fromEntries(Object.keys(greenhouse.manualTopics).map((topic) => [
    topic, greenhouse.manualTopics[topic] + lever.manualTopics[topic],
  ])), { contract_or_sponsorship_declaration: 15, current_employer: 4, education: 16,
    location_or_location_eligibility: 13, prior_employer_affiliation: 6, resume_document: 11,
    skills_projects_or_applicant_choice: 10, unclassified: 0 });
});

test("missing groups, non-Gold suggestions and drifting sources never become manual handoffs", () => {
  const replay = load("real-replay-both.json");
  const map = load("manual-topic-labels.v1.json");
  const form = replay.forms.find((f) => f.provider === "greenhouse");
  const baseline = auditManualGaps(corpus, replay, map);
  const candidates = baseline.rows.filter((r) => r.postingId === form.postingId);
  assert.ok(candidates.length >= 2);
  const [missing, wrong] = candidates;
  form.groups = form.groups.filter((q) => q.id !== missing.groupId);
  form.groups.find((q) => q.id === wrong.groupId).value = "not approved";
  const audit = auditManualGaps(corpus, replay, map);
  assert.equal(audit.rows.length, 75);
  assert.equal(audit.providers.greenhouse.requiredGroups.replayLeftBlank, 44);
  assert.equal(audit.rows.find((q) => q.postingId === form.postingId && q.groupId === missing.groupId).replayResult,
    "not_detected_as_required");
  assert.equal(audit.rows.find((q) => q.postingId === form.postingId && q.groupId === wrong.groupId).replayResult,
    "non_gold_suggestion");

  form.sourceSha256 = "a".repeat(64);
  const drift = auditManualGaps(corpus, replay, map);
  assert.equal(drift.allSourceFormsReplayed, false);
  assert.equal(drift.providers.greenhouse.requiredGroups.source, 76);
  assert.equal(drift.rows.length, 75 - candidates.length);
  assert.equal(drift.rows.some((q) => q.postingId === form.postingId), false);
});

test("unknown manual topics stay unclassified and cannot change required Gold counts", () => {
  const replay = load("real-replay-both.json");
  const map = load("manual-topic-labels.v1.json");
  delete map.resume_document;
  const audit = auditManualGaps(corpus, replay, map);
  assert.equal(audit.providers.greenhouse.manualTopics.unclassified, 7);
  assert.equal(audit.providers.lever.manualTopics.unclassified, 4);
  assert.equal(audit.providers.greenhouse.requiredGroups.approvedGoldValue, 30);
  assert.equal(audit.providers.lever.requiredGroups.approvedGoldValue, 25);
  map.duplicate = [map.education[0]];
  assert.throws(() => auditManualGaps(corpus, replay, map), /more than one topic/u);
});
