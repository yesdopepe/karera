import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("./reproduce.sh", import.meta.url));

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "karera-load-provenance-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const stubs = join(root, "stubs");
  const home = join(root, "home");
  const scratch = join(root, "tmp");
  for (const dir of [stubs, home, scratch, ...[
    "evaluation/load", "node_modules", "apps/web/node_modules", "packages/contracts/node_modules",
  ].map(dir => join(repo, dir))]) mkdirSync(dir, { recursive: true });

  const env = { PATH: `${stubs}:/usr/bin:/bin`, HOME: home, TMPDIR: scratch, GIT_CONFIG_NOSYSTEM: "1" };
  function run(command, args) {
    const result = spawnSync(command, args, { cwd: repo, env, encoding: "utf8", timeout: 5000 });
    assert.ifError(result.error);
    return result;
  }
  function git(...args) {
    const result = run("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture",
      "-c", "user.email=fixture@example.invalid", ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }

  const tracked = {
    "apps/web/source.txt": "reviewed app\n",
    "packages/contracts/fixture.txt": "reviewed contracts\n",
    "package.json": "{}\n",
    "pnpm-lock.yaml": "# fixture\n",
    "pnpm-workspace.yaml": "# fixture\n",
    "evaluation/load/smoke.js": "// reviewed anonymous harness\n",
    "evaluation/load/signed-in.mjs": "// reviewed signed-in harness\n",
  };
  for (const [file, data] of Object.entries(tracked)) writeFileSync(join(repo, file), data);
  copyFileSync(runner, join(repo, "evaluation/load/reproduce.sh"));
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "Synthetic provenance fixture");

  // Satisfy command discovery; none of these should ever be invoked.
  for (const name of ["node", "initdb", "pg_ctl", "k6"]) {
    writeFileSync(join(stubs, name), '#!/bin/sh\necho "Unexpected load command" >&2\nexit 97\n', { mode: 0o700 });
  }
  // Inspect the selected files in the disposable directory instead of
  // evaluating the isolated runner's here-doc. No cluster, load or sockets.
  writeFileSync(join(stubs, "bash"), `#!/bin/sh
set -eu
case "$SCENARIO" in
  anonymous) script=smoke.js ;;
  signed-in) script=signed-in.mjs ;;
  *) exit 98 ;;
esac
cat src/apps/web/source.txt "src/evaluation/load/$script"
`, { mode: 0o700 });

  return { repo, revision: git("rev-parse", "HEAD"), load: (...args) => run("/bin/bash", ["evaluation/load/reproduce.sh", ...args]) };
}

test("both modes label the exact app and harness commit, ignoring dirty checkout bytes", t => {
  const { repo, revision, load } = setup(t);
  for (const name of ["apps/web/source.txt", "evaluation/load/smoke.js", "evaluation/load/signed-in.mjs"]) {
    writeFileSync(join(repo, name), "uncommitted replacement\n");
  }
  for (const [options, path, name] of [
    [[], "smoke.js", "anonymous"],
    [["--signed-in"], "signed-in.mjs", "signed-in"],
  ]) {
    const output = load(...options);
    assert.equal(output.status, 0, output.stderr);
    assert.equal(output.stdout, [
      `App revision: ${revision}`,
      `Scenario source: evaluation/load/${path} at the same commit`,
      "reviewed app",
      `// reviewed ${name} harness`,
      "",
    ].join("\n"));
  }
});

test("an edited wrapper cannot produce a report attributed to a clean revision", t => {
  const { repo, load } = setup(t);
  writeFileSync(join(repo, "evaluation/load/reproduce.sh"), "\n# local edit\n", { flag: "a" });
  const output = load();
  assert.equal(output.status, 2);
  assert.equal(output.stdout, "");
  assert.match(output.stderr, /Refusing a load runner/);
});
