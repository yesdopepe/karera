import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { buildReview } from "../../apps/web/app/account/application-preview/greenhouse/answers.ts";
import { makeGreenhouseQuestionReader } from "../../apps/web/server/leads/greenhouse-questions.ts";
import { forms, unscoredLever } from "./cases.mjs";

const percent = (num, denom) => denom ? Math.round(10000 * num / denom) / 100 : null;
const present = (x, k) => Object.hasOwn(x, k);

// Same forms, scoring and contact data in both runs. The second run adds only
// two explicitly approved synthetic facts on the matching original form.
const approvedDetails = { portfolioUrl: "https://portfolio.example.invalid/deniz", earliestStartDate: "2027-04-15" };

async function execute(testCase, withApprovedDetails) {
  const { jobId, responseCode = 200, questions, contact, supplemental } = testCase;
  const requests = [];
  const read = makeGreenhouseQuestionReader(async (url, init) => {
    requests.push({ url, method: init?.method, body: init?.body });
    if (responseCode !== 200) return new Response(null, { status: responseCode });
    return Response.json({
      id: jobId, absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/" + jobId,
      title: "SYNTHETIC Evaluation Role", questions, ...supplemental,
    });
  });
  const response = await read(jobId);
  // Regressions may never escape the in-memory fetch double. Only the expected
  // public metadata GET is permitted, including on unsupported/closed fixtures.
  assert.deepEqual(requests, [{
    url: "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs/" + jobId + "?questions=true",
    method: "GET", body: undefined,
  }], testCase.id + ": unexpected request");
  assert.equal(response.status, testCase.expectedStatus, testCase.id + ": intake status");
  const base = { id: testCase.id, provider: testCase.provider, evidence: testCase.evidence, scenario: testCase.summary, status: response.status };
  if (response.status !== "ready") return base;

  const enriched = withApprovedDetails && testCase.id === "gh-15";
  const gold = enriched ? [testCase.gold[0], { state: "ready", value: approvedDetails.portfolioUrl },
    { state: "ready", value: approvedDetails.earliestStartDate }] : testCase.gold;
  const { answers, requiredOutstanding } = buildReview(response.questions, enriched ? { ...contact, ...approvedDetails } : contact);
  assert.equal(answers.length, testCase.gold.length, testCase.id + ": question count");
  if (testCase.expectedIds) assert.deepEqual(answers.map(a => a.id), testCase.expectedIds);
  const requiredFlags = testCase.gold.map((_, i) => !testCase.optionalIndexes?.includes(i));
  const requiredFields = requiredFlags.filter(Boolean).length;
  assert.deepEqual(answers.map(answer => answer.required), requiredFlags, testCase.id + ": required field flags");
  let correctReady = 0, expectedReady = 0, safeHold = 0, unsafeReady = 0;
  const disagreements = [];

  for (const [i, answer] of answers.entries()) {
    const expected = gold[i];
    const storedValue = present(answer, "value");
    const agrees = answer.state === expected.state && storedValue === present(expected, "value")
      && (!storedValue || answer.value === expected.value);
    if (!agrees) disagreements.push({ field: answer.id, expectedState: expected.state, observedState: answer.state });
    if (!answer.required) continue;
    if (expected.state === "ready") {
      expectedReady++;
      if (agrees) correctReady++;
      else if (answer.state === "ready" || storedValue) unsafeReady++;
    } else if (answer.state === "ready" || storedValue) {
      unsafeReady++;
    } else if (agrees) {
      safeHold++;
    }
  }
  // Wrong values and inappropriate abstentions both miss this metric. Safe
  // abstentions stay in the all-required denominator and aren't scored as fills.
  assert.equal(requiredOutstanding, answers.filter(a => a.required && a.state !== "ready").length);
  return { ...base, requiredFields, expectedFillableRequired: expectedReady,
    correctFilledRequired: correctReady, correctRequiredAbstentions: safeHold, unsafeRequiredSuggestions: unsafeReady, disagreements };
}

export async function run({ withApprovedDetails = false } = {}) {
  const measured = [];
  for (const testCase of forms) measured.push(await execute(testCase, withApprovedDetails));
  const ready = measured.filter(item => item.status === "ready");
  const total = key => ready.reduce((sum, item) => sum + item[key], 0);
  const all = total("requiredFields"), fillable = total("expectedFillableRequired"), correct = total("correctFilledRequired");
  return {
    evidence: "synthetic Greenhouse intake-and-mapping rehearsal; not Q3 final results",
    profileScenario: withApprovedDetails ? "two extra approved facts on gh-15" : "original contact-only profiles",
    executableSyntheticForms: ready.length,
    syntheticStatusOnlyCases: measured.length - ready.length,
    blockedLeverCases: unscoredLever.length,
    employerFormsEvaluated: 0,
    requiredFields: all,
    correctFilledRequired: correct,
    expectedFillableRequired: fillable,
    allRequiredFieldAccuracyPct: percent(correct, all),
    fillableRequiredFieldAccuracyPct: percent(correct, fillable),
    correctRequiredAbstentions: total("correctRequiredAbstentions"),
    unsafeRequiredSuggestions: total("unsafeRequiredSuggestions"),
    externalNetworkRequests: 0,
    applicationsSubmitted: 0,
    q3ThresholdAssessment: "not evaluated: no independently labeled Greenhouse+Lever form corpus",
    cases: [...measured, ...unscoredLever],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== "--with-approved-details")) {
    throw new Error("Usage: node evaluation/q3/run.mjs [--with-approved-details]");
  }
  const report = await run({ withApprovedDetails: args[0] === "--with-approved-details" });
  console.log(JSON.stringify(report, null, 2));
  if (report.cases.some(item => item.disagreements?.length)) process.exitCode = 1;
}
