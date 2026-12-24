import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";

const revisionPattern = /^[0-9a-f]{40}$/u;

// This is source-checkout provenance, not a claim about dependency bytes,
// deployed code, or when the original public form bytes were captured.
export function verifyReplayCheckout(repoRoot, claimedRevision) {
  assert.match(claimedRevision ?? "", revisionPattern, "set the exact adapter revision");
  // The native form also expands Windows short names such as RUNNER~1, which Git never prints.
  const root = realpathSync.native(repoRoot);
  const git = (...args) => execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd: root,
    env: { PATH: process.env.PATH, LANG: "C", GIT_OPTIONAL_LOCKS: "0" },
    encoding: "utf8",
    // Log concise assertions, not Git diagnostics that may expose local paths.
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 5_000,
  }).trim();
  let top, head, status;
  try {
    top = realpathSync.native(git("rev-parse", "--show-toplevel"));
    head = git("rev-parse", "--verify", "HEAD^{commit}");
    status = git("status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none");
  } catch {
    throw new Error("Q3 replay requires a readable Git checkout");
  }
  assert.ok(top === root, "Q3 replay requires the checkout root");
  assert.ok(head === claimedRevision, "adapter revision does not match checkout HEAD");
  assert.ok(!status, "Q3 replay requires a clean checkout");
  return head;
}

export function writeFreshReplayReport(path, report) {
  // Exclusive creation also refuses existing symlinks or archived reports.
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
}
