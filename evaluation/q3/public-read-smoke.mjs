// Separate from the fixture evaluator. Exactly one explicit public metadata
// GET on Karera's supported GitLab board; no form navigation or submissions.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeGreenhouseQuestionReader } from "../../apps/web/server/leads/greenhouse-questions.ts";

const [flag, id, ...rest] = process.argv.slice(2);
if (flag !== "--public-get" || !/^[1-9][0-9]{0,17}$/.test(id ?? "") || rest.length > 0) {
  console.error("Usage: node evaluation/q3/public-read-smoke.mjs --public-get <GitLab Greenhouse numeric posting ID>");
  process.exit(2);
}

const source = "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs/" + id + "?questions=true";
let getCount = 0;
let httpStatus = null;
const read = makeGreenhouseQuestionReader(async (url, init) => {
  assert.equal(url, source, "unexpected tool URL");
  assert.equal(init?.method, "GET", "refusing non-GET");
  assert.equal(init?.body, undefined, "refusing request bodies");
  assert.equal(init?.redirect, "error", "refusing redirects");
  assert.equal(getCount, 0, "refusing another request");
  getCount++;
  const response = await fetch(source, {
    method: "GET", redirect: "error", headers: { Accept: "application/json" },
    signal: init.signal,
  });
  httpStatus = response.status;
  return response;
});
const result = await read(id);
const report = {
  evidence: "live unlabeled public metadata smoke, excluded from Q3 scores",
  capturedUtc: new Date().toISOString(), source, httpStatus,
  readAttempts: getCount, externalWrites: 0, applicationSubmissions: 0, status: result.status,
};
if (result.status === "ready") {
  const questions = result.questions;
  Object.assign(report, {
    postingUrl: result.url,
    normalizedQuestionMetadataSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex"),
    questionCount: questions.length,
    requiredFlagCount: questions.filter(q => q.required).length,
    knownRequiredContactQuestionCount: questions.filter(q => q.required && q.suggest !== null).length,
  });
} else {
  process.exitCode = 1;
}
console.log(JSON.stringify(report, null, 2));
