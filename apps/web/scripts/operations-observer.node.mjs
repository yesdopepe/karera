import assert from "node:assert/strict";
import test from "node:test";
import { createOperationsObserver, failureSql } from "./operations-observer.mjs";

test("observation exposes aggregate statuses without IDs or arbitrary row fields", async () => {
  const records = [];
  const observer = createOperationsObserver(async (sql) => {
    assert.equal(sql, failureSql);
    return { rows: [{ workflows: 1, messages: 0, applications: 2, token: "secret-canary" }] };
  }, (entry) => records.push(entry));
  assert.equal(observer.ready(0), false);
  assert.equal(await observer.poll(0), 15_000);
  assert.equal(observer.ready(30_000), true);
  assert.equal(observer.ready(30_001), false);
  await observer.poll(15_000);
  assert.deepEqual(records, [{ event: "failed_work_totals", counts: { workflows: 1, messages: 0, applications: 2 } }]);
});

test("unavailable DB causes capped retries, redacted logs and readiness recovery", async () => {
  const records = [];
  let fail = false;
  const observer = createOperationsObserver(async () => {
    if (fail) throw new Error("postgresql://user:secret@db/mydb");
    return { rows: [{ workflows: 1, messages: 0, applications: 2 }] };
  }, (entry) => records.push(entry));
  await observer.poll(0);
  fail = true;
  const delays = [];
  for (const time of [15_000, 30_000, 60_000, 120_000]) delays.push(await observer.poll(time));
  assert.deepEqual(delays, [15_000, 30_000, 60_000, 60_000]);
  assert.equal(observer.ready(120_000), false);
  fail = false;
  assert.equal(await observer.poll(180_000), 15_000);
  assert.equal(observer.ready(180_000), true);
  assert.equal(records.at(-1).event, "failed_work_totals");
  assert.doesNotMatch(JSON.stringify(records), /secret|postgresql:/);
});
