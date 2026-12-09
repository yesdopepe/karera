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
python3 evaluation/q1/generate_profiles.py --check > "$out/q1-fixture-check.txt"
python3 -m unittest discover -s evaluation/q1 > "$out/q1-tests.txt" 2>&1
for seed in 401 402 403; do
  python3 evaluation/q1/rehearsal.py --profiles evaluation/q1/profiles.v2.json --pair-seed "$seed" > "$out/q1-synthetic-${seed}.json"
done
node --test evaluation/outreach/score.test.mjs > "$out/q2-scorer-tests.txt"
pnpm --dir apps/web exec vitest run --root ../.. evaluation/outreach/pilot.integration.test.ts > "$out/q2-pilot-tests.txt"
node --test evaluation/q3/run.test.mjs evaluation/q3/real-score.test.mjs > "$out/q3-tests.txt"
node evaluation/q3/real-score.mjs evaluation/q3/real-corpus-greenhouse.json evaluation/q3/real-corpus-lever.json -- evaluation/q3/real-replay-both.json > "$out/q3-static-replay.json"
git rev-parse HEAD > "$out/checkout-revision.txt"
printf '%s\n' 'Partial evidence: synthetic Q1, Q2 dry-run preflight, and Q3 static replay. No employer form, Gmail, deploy, or database calls.' > "$out/SCOPE.txt"
printf 'Partial evaluation evidence saved to %s\n' "$out"
