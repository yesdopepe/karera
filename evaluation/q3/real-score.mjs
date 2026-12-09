import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const providers = new Set(["greenhouse", "lever"]);
const labels = new Set(["required", "optional", "conditional", "unknown"]);
const sha256 = /^[0-9a-f]{64}$/u;
const exactLabel = (label) => label.normalize("NFC").trim().replace(/\s+/gu, " ");
const percent = (correct, total) => total > 0 ? Math.round(10_000 * correct / total) / 100 : null;
const key = ({ provider, postingId }) => provider + ":" + postingId;
const validId = ({ provider, postingId }) => provider === "greenhouse" ? /^\d{1,18}$/u.test(postingId) :
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(postingId);
const val = (x) => x === null || (typeof x === "string" && x.length > 0);

function indexed(list, makeKey, area) {
  assert(Array.isArray(list), area + " must be an array");
  const rows = new Map();
  for (const item of list) {
    const id = makeKey(item);
    assert(typeof id === "string" && id.length > 0, "empty ID: " + area);
    assert(!rows.has(id), "duplicate ID: " + area + " " + id);
    rows.set(id, item);
  }
  return rows;
}

function validateFormIdentity(item) {
  assert(providers.has(item.provider) && typeof item.postingId === "string" && validId(item), "unknown form identity");
}
function validateQuestion(q, valueKey) {
  assert(labels.has(q.requiredness) && typeof q.label === "string" && exactLabel(q.label).length > 0, "unrecognized field");
  assert(val(q[valueKey]), "bad value evidence");
}
function empty() {
  return { listed: 0, observed: 0, replayed: 0, unavailable: 0, unscored: 0, sourceDrift: 0,
    knownRequiredInventory: 0, knownOptionalInventory: 0, conditionalOrUnknownInventory: 0,
    allRequired: 0, detectedRequired: 0, missedRequired: 0, readyRequired: 0, correctRequired: 0,
    goldFillableRequired: 0, correctManualRequired: 0, unsafeSuggestions: 0, unexpectedAdapterGroups: 0 };
}

/** Offline, independent-review comparison. Manual does not count as a fill. */
export function scoreRealForms(corpora, observationSets) {
  assert(Array.isArray(corpora) && corpora.length > 0, "corpus missing");
  assert(Array.isArray(observationSets), "observations missing");
  const available = [];
  for (const corpus of corpora) {
    assert(corpus.version === 1 && corpus.kind === "read-only-initial-form-metadata", "bad corpus version");
    assert(Array.isArray(corpus.forms), "corpus forms missing");
    available.push(...corpus.forms);
  }
  const candidate = indexed(available, key, "candidate forms");
  const obs = [];
  for (const set of observationSets) {
    assert(set.version === 1 && set.kind === "read-only-adapter-observations" &&
      typeof set.revision === "string" && /^[0-9a-f]{40}$/u.test(set.revision), "bad observation metadata");
    assert(set.liveWrites === 0 && set.applicationsSubmitted === 0 && Array.isArray(set.forms),
      "observations must explicitly attest to a read-only run");
    obs.push(...set.forms.map((form) => ({ ...form, revision: set.revision })));
  }
  assert(new Set(obs.map((form) => form.revision)).size <= 1, "score one adapter revision at a time");
  const predictions = indexed(obs, key, "adapter forms");
  for (const [id, form] of predictions) {
    validateFormIdentity(form);
    assert(candidate.has(id), "adapter observation outside frozen corpus");
  }

  const counts = Object.fromEntries([...providers].map((p) => [p, empty()]));
  const rows = [];
  for (const [id, form] of candidate) {
    validateFormIdentity(form);
    const report = counts[form.provider];
    const prediction = predictions.get(id);
    const row = { provider: form.provider, postingId: form.postingId, state: "unscored", required: null, requiredCorrect: null };
    rows.push(row);
    report.listed++;
    if (form.state === "blocked") { report.unavailable++; row.state = "source-unavailable"; continue; }
    assert(form.state === "observed" && sha256.test(form.sourceSha256), "invalid source observation");
    const gold = indexed(form.groups, (q) => q.id, "gold questions " + id);
    assert(gold.size > 0, "observed snapshot cannot omit all groups");
    for (const q of gold.values()) {
      validateQuestion(q, "expectedValue");
      assert(!(q.expectedValue !== null && (q.requiredness === "conditional" || q.requiredness === "unknown")),
        "uncertain target cannot have an automatic expected answer");
    }
    const required = [...gold.values()].filter((q) => q.requiredness === "required");
    const optional = [...gold.values()].filter((q) => q.requiredness === "optional");
    row.required = required.length;
    report.observed++;
    report.knownRequiredInventory += required.length;
    report.knownOptionalInventory += optional.length;
    report.conditionalOrUnknownInventory += gold.size - required.length - optional.length;

    if (prediction?.sourceSha256 && prediction.sourceSha256 !== form.sourceSha256) {
      report.sourceDrift++;
      report.unscored++;
      row.state = "source-drift";
      continue;
    }
    if (prediction?.state !== "replayed") { report.unscored++; continue; }
    assert(prediction.sourceSha256 === form.sourceSha256, "observation needs exact source digest");
    const actual = indexed(prediction.groups, (q) => q.id, "adapter questions " + id);
    for (const q of actual.values()) validateQuestion(q, "value");
    report.replayed++;
    report.allRequired += required.length;
    row.state = "replayed";
    row.requiredCorrect = 0;

    const matched = new Map();
    for (const q of actual.values()) {
      const expected = gold.get(q.id);
      if (!expected || exactLabel(expected.label) !== exactLabel(q.label)) {
        report.unexpectedAdapterGroups++;
        if (q.value !== null) report.unsafeSuggestions++;
      } else {
        matched.set(q.id, q);
        if (q.value !== null && (q.value !== expected.expectedValue ||
          expected.requiredness === "conditional" || expected.requiredness === "unknown")) report.unsafeSuggestions++;
      }
    }
    for (const q of required) {
      const got = matched.get(q.id);
      if (q.expectedValue !== null) report.goldFillableRequired++;
      if (got?.requiredness !== "required") { report.missedRequired++; continue; }
      report.detectedRequired++;
      if (got.value !== null) report.readyRequired++;
      if (q.expectedValue === null && got.value === null) report.correctManualRequired++;
      if (q.expectedValue !== null && got.value === q.expectedValue) { report.correctRequired++; row.requiredCorrect++; }
    }
  }
  const summarized = Object.fromEntries(Object.entries(counts).map(([p, c]) => [p, {
    ...c, detectedRequiredPct: percent(c.detectedRequired, c.allRequired),
    requiredCorrectPct: percent(c.correctRequired, c.allRequired),
  }]));
  return { providers: summarized, forms: rows, adapterRevision: obs[0]?.revision ?? null,
    completeReplay: Object.values(counts).every((c) => c.listed > 0 && c.replayed === c.listed),
    officialQ3Pass: null,
    limitation: "Static snapshot coverage only; dynamic validation, actual browser fills and campaign cancellation were not evaluated." };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  const separator = paths.indexOf("--");
  if (separator !== 2) throw Error("Usage: node real-score.mjs GREENHOUSE.json LEVER.json -- [OBSERVATIONS.json ...]");
  const load = (path) => JSON.parse(readFileSync(path, "utf8"));
  console.log(JSON.stringify(scoreRealForms(paths.slice(0, 2).map(load), paths.slice(3).map(load)), null, 2));
}
