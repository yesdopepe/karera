import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifyReplayCheckout, writeFreshReplayReport } from "./replay-provenance.mjs";

test("accepts only the actual clean tracked adapter revision", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "karera-q3-checkout-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd: repo, env: { PATH: process.env.PATH, LANG: "C", HOME: repo, GIT_CONFIG_NOSYSTEM: "1" },
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  git("init", "--quiet", "--object-format=sha1");
  const script = join(repo, "adapter.js");
  writeFileSync(script, "// exact fixture\n");
  git("add", "adapter.js");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture");
  const current = git("rev-parse", "HEAD");
  assert.equal(verifyReplayCheckout(repo, current), current);
  assert.throws(() => verifyReplayCheckout(repo, "f".repeat(40)), /does not match checkout HEAD/);
  assert.throws(() => verifyReplayCheckout(repo, current.slice(0, 7)), /set the exact adapter revision/);
  const nested = join(repo, "nested");
  mkdirSync(nested);
  assert.throws(() => verifyReplayCheckout(nested, current), /checkout root/);
  writeFileSync(script, "// changed fixture\n");
  assert.throws(() => verifyReplayCheckout(repo, current), /clean checkout/);
  git("add", "adapter.js");
  assert.throws(() => verifyReplayCheckout(repo, current), /clean checkout/);
  git("reset", "--hard", "HEAD");
  writeFileSync(join(repo, "untracked.js"), "// unexpected fixture\n");
  assert.throws(() => verifyReplayCheckout(repo, current), /clean checkout/);
});

test("requires a fresh report path; will not replace snapshots or follow existing symlinks", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "karera-q3-report-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const reportPath = join(folder, "report.json");
  writeFreshReplayReport(reportPath, { fresh: true });
  assert.deepEqual(JSON.parse(readFileSync(reportPath, "utf8")), { fresh: true });
  assert.throws(() => writeFreshReplayReport(reportPath, { override: true }), { code: "EEXIST" });
  const link = join(folder, "existing-link.json");
  symlinkSync(reportPath, link);
  assert.throws(() => writeFreshReplayReport(link, { override: true }), { code: "EEXIST" });
  assert.deepEqual(JSON.parse(readFileSync(reportPath, "utf8")), { fresh: true });
});
