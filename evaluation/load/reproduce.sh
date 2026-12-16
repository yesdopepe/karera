#!/usr/bin/env bash
set -euo pipefail

# No configurable host, forwarded arguments, config profiles, or inherited app secrets.
scenario=anonymous
load_script=evaluation/load/smoke.js
if [[ $# == 1 && $1 == --signed-in ]]; then
  scenario=signed-in
  load_script=evaluation/load/signed-in.mjs
elif (( $# )); then
  echo 'Usage: bash evaluation/load/reproduce.sh [--signed-in]' >&2
  exit 2
fi
runner_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
runner="$runner_dir/$(basename -- "${BASH_SOURCE[0]}")"
cd -- "$runner_dir/../.."
revision=$(git rev-parse --verify 'HEAD^{commit}')
if ! git show "$revision:evaluation/load/reproduce.sh" | cmp -s -- - "$runner"; then
  echo 'Refusing a load runner that does not match the reviewed commit.' >&2
  exit 2
fi
for tool in node git initdb pg_ctl; do command -v "$tool" >/dev/null; done
if [[ $scenario == anonymous ]]; then command -v k6 >/dev/null; fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/src" "$work/home"
echo "App revision: $revision"
echo "Scenario source: $load_script at the same commit"
git archive "$revision" apps/web packages/contracts package.json pnpm-lock.yaml pnpm-workspace.yaml "$load_script" | tar -xf - -C "$work/src"
for dir in . apps/web packages/contracts; do
  cp -a "$dir/node_modules" "$work/src/$dir/"
done
cd "$work"
env -i PATH="$PATH" LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}" HOME="$work/home" SCENARIO="$scenario" bash <<'ISOLATED'
set -euo pipefail
work=$PWD
cd src/apps/web
if compgen -G '.env*' >/dev/null; then echo 'Refusing app environment files' >&2; exit 1; fi
node --version
node -p '"Next.js " + require("next/package.json").version'
initdb --version
if [[ $SCENARIO == anonymous ]]; then k6 version; fi
password=$(node -p 'crypto.randomBytes(32).toString("hex")')
echo "$password" > "$work/pg-password"
initdb -D "$work/db" -U postgres --auth=scram-sha-256 --pwfile="$work/pg-password" --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$work/db" -l "$work/db.log" -o "-h 127.0.0.1 -p 39175 -c unix_socket_directories=''" -w start
cleanup() {
  if [[ -n ${web:-} ]]; then
    kill "$web" 2>/dev/null || true
    wait "$web" || true
  fi
  pg_ctl -D "$work/db" -m fast -w stop
}
trap cleanup EXIT
export DATABASE_URL="postgresql://postgres:$password@127.0.0.1:39175/postgres" DATABASE_MAX_CONNECTIONS=4
export BETTER_AUTH_URL=http://127.0.0.1:39176 NEXT_PUBLIC_APP_URL=http://127.0.0.1:39176
BETTER_AUTH_SECRET=$(node -p 'crypto.randomBytes(32).toString("hex")')
export BETTER_AUTH_SECRET NEXT_TELEMETRY_DISABLED=1 KARERA_ASSISTANT_MODE=deterministic
node node_modules/drizzle-kit/bin.cjs migrate
if [[ $SCENARIO == signed-in ]]; then
  node node_modules/next/dist/bin/next build --webpack
else
  node node_modules/next/dist/bin/next build
fi
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 39176 > "$work/web.log" 2>&1 &
web=$!
# Only probe after our server reports it owns the port. Never fall back to another listener.
for attempt in {1..60}; do
  kill -0 "$web" 2>/dev/null || { cat "$work/web.log" >&2; exit 1; }
  if grep -q 'Ready in' "$work/web.log"; then break; fi
  sleep 0.25
done
grep -q 'Ready in' "$work/web.log" || { cat "$work/web.log" >&2; exit 1; }
node --input-type=module <<'JS'
import assert from "node:assert/strict";
const get = (path) => fetch("http://127.0.0.1:39176" + path, { redirect: "error", signal: AbortSignal.timeout(3000) });
assert.equal((await (await get("/api/health")).json()).service, "karera-web");
assert.equal((await (await get("/api/ready")).json()).database, "ready");
JS
kill -0 "$web"
if [[ $SCENARIO == signed-in ]]; then
  env -i HOME="$work/home" PATH="$PATH" KARERA_DISPOSABLE_LOAD=1 node "$work/src/evaluation/load/signed-in.mjs"
else
  env -i HOME="$work/home" PATH="$PATH" KARERA_DISPOSABLE_LOAD=1 k6 run --quiet --no-usage-report --summary-time-unit=ms "$work/src/evaluation/load/smoke.js"
fi
ISOLATED
