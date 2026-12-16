import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { rehearsalCheck } from "./rehearsal-check.mjs";

const revision = "a".repeat(40);
const previous = "b".repeat(40);
const exact = { revision, status: "pass" };
const ready = { revision, status: "ready", target: "preview", id: "dpl_Example" };
const auth = { ...exact, id: ready.id, stableAliasConfirmed: true, syntheticAccount: true };
const record = {
  revision, mainCi: exact, previewBuild: ready, previewSession: auth, offlineReplay: exact, reviewOnly: true,
};

test("requires exact CI, a built-in protected Preview and synthetic session on the same deployment", () => {
  assert.deepEqual(rehearsalCheck(record, revision), {
    revision, mode: "protected-preview", mainCi: "pass", previewBuild: "ready",
    previewSession: "pass", offlineReplay: "pass", reviewOnly: true,
  });
  for (const changes of [
    { mainCi: { ...exact, revision: previous } },
    { mainCi: { ...exact, status: "fail" } },
    { previewBuild: { ...ready, revision: previous } },
    { previewBuild: { ...ready, target: "production" } },
    { previewBuild: { ...ready, target: "custom" } },
    { previewBuild: { ...ready, target: null } },
    { previewSession: null },
    { previewSession: { ...auth, revision: previous } },
    { previewSession: { ...auth, id: "dpl_Different" } },
    { previewSession: { ...auth, stableAliasConfirmed: false } },
    { previewSession: { ...auth, syntheticAccount: false } },
    { previewSession: { ...auth, status: "fail" } },
  ]) assert.equal(rehearsalCheck({ ...record, ...changes }, revision).mode, "offline-replay-only");
});

test("doesn't confuse quota, an older deployed revision or a READY build with signed-in evidence", () => {
  const quota = rehearsalCheck({
    ...record, previewBuild: { ...ready, id: null, status: "quota-blocked" }, previewSession: null,
  }, revision);
  assert.deepEqual(quota, {
    revision, mode: "offline-replay-only", mainCi: "pass", previewBuild: "quota-blocked",
    previewSession: "not-run", offlineReplay: "pass", reviewOnly: true,
  });
  const old = rehearsalCheck({
    ...record, previewBuild: { ...ready, revision: previous }, previewSession: { ...auth, revision: previous },
  }, revision);
  assert.equal(old.previewBuild, "different-revision");
  assert.equal(old.previewSession, "different-revision");
  const noSession = rehearsalCheck({ ...record, previewSession: null, offlineReplay: null }, revision);
  assert.equal(noSession.previewBuild, "ready");
  assert.equal(noSession.previewSession, "not-run");
  assert.equal(noSession.mode, "hold");
});

test("older offline replay doesn't authorize demo for the selected revision; review-only is required", () => {
  const old = rehearsalCheck({
    ...record, previewBuild: null, previewSession: null, offlineReplay: { ...exact, revision: previous },
  }, revision);
  assert.equal(old.offlineReplay, "different-revision");
  assert.equal(old.mode, "hold");
  assert.equal(rehearsalCheck({ ...record, reviewOnly: false }, revision).mode, "hold");
});

test("rejects an invalid record, an independently mismatched SHA, and fields outside demo scope", () => {
  const failed = { error: "invalid-or-mismatched-record" };
  assert.deepEqual(rehearsalCheck(record, previous), failed);
  for (const invalid of [
    null, [], { ...record, revision: "abc" }, { ...record, score: "placeholder" },
    { ...record, previewBuild: { ...ready, id: null } },
    { ...record, previewSession: { ...auth, privateNotes: "fixture" } },
    { ...record, offlineReplay: { status: "pass" } },
  ]) assert.deepEqual(rehearsalCheck(invalid, revision), failed);
});

test("CLI emits redacted classification and appropriate statuses", () => {
  const script = fileURLToPath(new URL("./rehearsal-check.mjs", import.meta.url));
  const specimen = fileURLToPath(new URL("./specimen.json", import.meta.url));
  const invoke = (path, sha) => spawnSync(process.execPath, [script, path, sha], { encoding: "utf8", env: {} });
  const valid = invoke(specimen, revision);
  assert.equal(valid.status, 0);
  assert.equal(valid.stderr, "");
  assert.equal(JSON.parse(valid.stdout).mode, "offline-replay-only");
  assert.equal(JSON.parse(valid.stdout).revision, revision);
  const rejected = invoke("/invalid/fixture", revision);
  assert.equal(rejected.status, 2);
  assert.equal(rejected.stderr, "");
  assert.deepEqual(JSON.parse(rejected.stdout), { error: "invalid-or-mismatched-record" });
  const folder = mkdtempSync(join(tmpdir(), "karera-demo-fixture-"));
  try {
    const path = join(folder, "fixture.json");
    writeFileSync(path, JSON.stringify({ ...record, previewSession: null, offlineReplay: null }));
    const pending = invoke(path, revision);
    assert.equal(pending.status, 1);
    assert.equal(pending.stderr, "");
    assert.equal(JSON.parse(pending.stdout).mode, "hold");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  const mismatch = invoke(specimen, previous);
  assert.equal(mismatch.status, 2);
  assert.equal(mismatch.stderr, "");
});
