#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 ]]; then
  echo 'Usage: bash evaluation/release/reproduce.sh NEW_OUTPUT_DIRECTORY' >&2
  exit 2
fi
if ! mkdir -- "$1"; then
  echo 'Choose a new output directory; existing reports are not overwritten.' >&2
  exit 2
fi
out=$(cd -- "$1" && pwd)
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
export NO_COLOR=1
if [[ ! -f apps/web/node_modules/vitest/vitest.mjs ]]; then
  echo 'Install the pinned workspace dependencies with pnpm install --frozen-lockfile before the offline run.' >&2
  exit 2
fi
run_web_test() {
  (cd apps/web; node node_modules/vitest/vitest.mjs run --root ../.. "$@")
}
python3 evaluation/q1/generate_profiles.py --check > "$out/q1-fixture-check.txt"
python3 -m unittest discover -s evaluation/q1 > "$out/q1-tests.txt" 2>&1
for seed in 401 402 403; do
  python3 evaluation/q1/rehearsal.py --profiles evaluation/q1/profiles.v2.json --pair-seed "$seed" > "$out/q1-synthetic-${seed}.json"
done
python3 evaluation/q1/multiseed.py --check > "$out/q1-public-replay-check.txt"
python3 evaluation/q1/multiseed.py --stdout > "$out/q1-public-replay.json"
python3 evaluation/q1/label_audit.py --check > "$out/q1-label-audit-check.txt"
python3 evaluation/q1/label_audit.py --stdout > "$out/q1-label-audit.json"
python3 evaluation/q1/shared_label_replay.py --check > "$out/q1-shared-label-check.txt"
cp evaluation/q1/shared-label-replay.v1.{json,csv} "$out/"
if python3 -c 'import numpy' 2>/dev/null; then
  python3 -m unittest discover -s evaluation/q1/benchmark > "$out/q1-benchmark-tests.txt" 2>&1
  # Every number of the four-method comparison from the saved model replies. About 10 minutes.
  python3 evaluation/q1/benchmark/run_benchmark.py --check > "$out/q1-benchmark-check.txt"
  cp evaluation/q1/benchmark/results/{results.json,summary.csv,curves.csv,learning-curves.svg} "$out/"
else
  echo 'Not run: the four-method comparison needs numpy.' | tee "$out/q1-benchmark-check.txt" >&2
fi
node --test evaluation/outreach/score.test.mjs > "$out/q2-scorer-tests.txt"
run_web_test evaluation/outreach/product/scoring.test.ts evaluation/q3/product/scoring.test.ts > "$out/q2-q3-product-scoring-tests.txt"
node --test evaluation/load/product.test.mjs > "$out/load-scenario-tests.txt"
node --test evaluation/q3/run.test.mjs evaluation/q3/real-score.test.mjs > "$out/q3-tests.txt"
node evaluation/q3/real-score.mjs evaluation/q3/real-corpus-greenhouse.json evaluation/q3/real-corpus-lever.json -- evaluation/q3/real-replay-both.json > "$out/q3-static-replay.json"
run_web_test evaluation/q3/draft-replay.test.ts > "$out/q3-draft-replay-tests.txt"
node evaluation/q3/manual-gap-audit.mjs > "$out/q3-manual-gap-audit.json"
git rev-parse HEAD > "$out/checkout-revision.txt"
# A revision by itself cannot identify a run made with uncommitted changes.
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  printf '%s\n' 'Working tree has tracked edits; not a clean revision replay.' > "$out/worktree-status.txt"
else
  printf '%s\n' 'Tracked working tree is clean.' > "$out/worktree-status.txt"
fi
printf '%s\n' 'Partial evidence: four-method Q1 comparison from saved model replies when numpy is present, earlier Q1 pilots, Q2 fixture/source scorer checks, and Q3 frozen forms and draft replay. No live inference, employer form, Gmail, deployment, or database calls.' > "$out/SCOPE.txt"
python3 - "$out" <<'PYHASH'
from hashlib import sha256
from pathlib import Path
from sys import argv

root = Path(argv[1])
manifest = "".join(f"{sha256(p.read_bytes()).hexdigest()}  {p.name}\n"
                   for p in sorted(root.iterdir()) if p.is_file())
(root / "SHA256SUMS").write_text(manifest, encoding="utf-8")
PYHASH
printf 'Partial evaluation evidence saved to %s\n' "$out"
