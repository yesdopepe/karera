import assert from "node:assert/strict";
import test from "node:test";
import { run } from "./run.mjs";

test("synthetic dry-run report distinguishes all-required accuracy and safe abstention", async () => {
  const result = await run();
  assert.deepEqual({
    forms: result.executableSyntheticForms, intake: result.syntheticStatusOnlyCases,
    blocked: result.blockedLeverCases, employers: result.employerFormsEvaluated,
    required: result.requiredFields, filled: result.correctFilledRequired,
    fillable: result.expectedFillableRequired, abstained: result.correctRequiredAbstentions,
    unsafe: result.unsafeRequiredSuggestions, outbound: result.externalNetworkRequests, submissions: result.applicationsSubmitted,
    accuracy: result.allRequiredFieldAccuracyPct, conditional: result.fillableRequiredFieldAccuracyPct,
  }, {
    forms: 15, intake: 4, blocked: 2, employers: 0, required: 43, filled: 23, fillable: 23, abstained: 20,
    unsafe: 0, outbound: 0, submissions: 0, accuracy: 53.49, conditional: 100,
  });
  assert.ok(result.cases.every(row => !row.disagreements?.length));
  assert.equal(new Set(result.cases.map(x => x.id)).size, result.cases.length);
});

test("approved portfolio and start date raise coverage without changing the forms or denominator", async () => {
  const baseline = await run();
  const result = await run({ withApprovedDetails: true });
  assert.equal(result.requiredFields, baseline.requiredFields);
  assert.deepEqual(result.cases.map(x => x.id), baseline.cases.map(x => x.id));
  assert.equal(result.correctFilledRequired, 25);
  assert.equal(result.allRequiredFieldAccuracyPct, 58.14);
  assert.equal(result.correctRequiredAbstentions, 18);
  assert.equal(result.unsafeRequiredSuggestions, 0);
  assert.equal(result.applicationsSubmitted, 0);
  assert.ok(result.cases.every(row => !row.disagreements?.length));
});
