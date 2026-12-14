import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { scoreRealForms } from "./real-score.mjs";

const normalize = (label) => label.normalize("NFC").trim().replace(/\s+/gu, " ");
const formKey = ({ provider, postingId }) => provider + ":" + postingId;
const local = (file) => new URL(file, import.meta.url);

export function auditManualGaps(corpora, observations, topicLabels) {
  // Reuse the scoring harness's source/revision, requiredness and value checks.
  const baseline = scoreRealForms(corpora, [observations]);
  const topics = new Map();
  for (const [topic, titles] of Object.entries(topicLabels)) {
    assert(Array.isArray(titles) && topic !== "unclassified", "invalid topic dictionary");
    for (const label of titles) {
      const k = normalize(label);
      assert(!topics.has(k), "question has more than one topic: " + k);
      topics.set(k, topic);
    }
  }

  const replay = new Map(observations.forms.map((f) => [formKey(f), f]));
  const source = new Map(corpora.flatMap((c) => c.forms).map((f) => [formKey(f), f]));
  const count = (rows, predicate) => rows.filter(predicate).length;
  const byProvider = Object.fromEntries(Object.entries(baseline.providers).map(([provider, s]) => [
    provider,
    {
      sourceForms: { listed: s.listed, observed: s.observed, replayed: s.replayed },
      requiredGroups: { source: s.knownRequiredInventory, replayed: s.allRequired,
        approvedGoldValue: s.goldFillableRequired, noApprovedGoldValue: s.allRequired - s.goldFillableRequired,
        replayLeftBlank: s.correctManualRequired },
      excludedConditionalOrUnknownSourceGroups: s.conditionalOrUnknownInventory,
      manualTopics: Object.fromEntries([...Object.keys(topicLabels), "unclassified"].map((k) => [k, 0])),
    },
  ]));
  const rows = [];
  for (const form of baseline.forms.filter((f) => f.state === "replayed")) {
    const k = formKey(form);
    const gold = source.get(k);
    const actualById = new Map(replay.get(k).groups.map((q) => [q.id, q]));
    for (const group of gold.groups) {
      if (group.requiredness !== "required" || group.expectedValue !== null) continue;
      const actual = actualById.get(group.id);
      const sameGroup = actual?.requiredness === "required" && normalize(actual.label) === normalize(group.label);
      const replayResult = !sameGroup ? "not_detected_as_required" : actual.value === null ? "left_blank" : "non_gold_suggestion";
      const topic = topics.get(normalize(group.label)) ?? "unclassified";
      if (replayResult === "left_blank") byProvider[form.provider].manualTopics[topic]++;
      rows.push({ provider: form.provider, postingId: form.postingId, groupId: group.id,
        label: group.label, topic, approvedGoldValue: false, replayResult });
    }
  }
  for (const [provider, stats] of Object.entries(byProvider)) {
    const p = rows.filter((row) => row.provider === provider);
    assert.equal(p.length, stats.requiredGroups.noApprovedGoldValue);
    assert.equal(count(p, (r) => r.replayResult === "left_blank"), stats.requiredGroups.replayLeftBlank);
  }
  return {
    adapterRevision: baseline.adapterRevision,
    allSourceFormsReplayed: baseline.completeReplay,
    providers: byProvider,
    rows,
    scope: "Historical frozen snapshots only. No approved Gold value means no exact target was provided for this synthetic profile. Topics describe question text, not safety, recoverability or a new score. An absent group, uncertain requiredness or non-Gold suggestion is not counted as left blank.",
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 2) throw Error("Usage: node evaluation/q3/manual-gap-audit.mjs");
  const files = ["real-corpus-greenhouse.json", "real-corpus-lever.json",
    "real-replay-both.json", "manual-topic-labels.v1.json"];
  const bytes = files.map((name) => readFileSync(local(name)));
  const [greenhouse, lever, replay, labels] = bytes.map((b) => JSON.parse(b));
  const inputsSha256 = Object.fromEntries(files.map((name, i) => [
    name, createHash("sha256").update(bytes[i]).digest("hex"),
  ]));
  console.log(JSON.stringify({ inputsSha256, ...auditManualGaps([greenhouse, lever], replay, labels) }, null, 2));
}
