#!/usr/bin/env bash
# Local test harness only. Do not run with a linked/real application environment.
set -euo pipefail
umask 077

if [[ "${KARERA_UI_DISPOSABLE:-}" != 1 || $EUID == 0 ]]; then
  echo "Run as a non-root user with KARERA_UI_DISPOSABLE=1 in a disposable checkout." >&2
  exit 1
fi

case "${1:-onboarding}" in
  onboarding) scenario=onboarding ;;
  chat-utilities) scenario=chat-utilities ;;
  job-matches) scenario=job-matches ;;
  draft-focus) scenario=draft-focus ;;
  saved-chat-rail) scenario=saved-chat-rail ;;
  account-shell) scenario=account-shell ;;
  *) echo "Choose onboarding, chat-utilities, job-matches, draft-focus, saved-chat-rail, or account-shell." >&2; exit 1 ;;
esac

ui=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
repo=$(cd "$ui/../.." && pwd -P)
web="$repo/apps/web"
for dir in "$repo" "$web"; do
  for file in "$dir"/.env "$dir"/.env.*; do
    if [[ ( -e "$file" || -L "$file" ) && "$file" != "$dir/.env.example" ]]; then
      echo "Refusing to load environment files; use a fresh disposable checkout." >&2
      exit 1
    fi
  done
done
for tool in node python3 curl openssl initdb pg_ctl postgres; do
  command -v "$tool" >/dev/null || { echo "Missing prerequisite: $tool" >&2; exit 1; }
done
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || (major === 22 && minor < 13)) { console.error("Use Node 22.13 or newer."); process.exit(1); }'
cd "$web"
[[ -f node_modules/next/dist/bin/next && -f node_modules/drizzle-kit/bin.cjs ]] ||
  { echo "Install repository dependencies with pnpm install --frozen-lockfile." >&2; exit 1; }

work=$(mktemp -d "${TMPDIR:-/tmp}/karera-onboarding-XXXXXXXX")
work=$(cd "$work" && pwd -P)
mkdir "$work/home"
next_pid= proxy_pid= pg_started=
cleanup() {
  local status=$?
  trap - EXIT
  for pid in "$proxy_pid" "$next_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
  if [[ -n "$pg_started" ]] && pg_ctl -D "$work/db" status >/dev/null 2>&1; then
    pg_ctl -D "$work/db" -m fast -w stop >/dev/null || { echo "Could not stop the disposable PostgreSQL instance: $work" >&2; return 1; }
  fi
  if ((status != 0)); then
    for log in "$work"/{build,next,proxy}.log; do
      if [[ -s "$log" ]]; then tail -30 "$log" >&2; fi
    done
  fi
  rm -rf -- "$work"
  return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Reserve distinct loopback ports during selection. If a later bind loses a race,
# startup fails below rather than falling through to someone else's service.
read -r pg_port app_port tls_port < <(python3 - <<'PY'
import socket
sockets = [socket.socket() for _ in range(3)]
for handle in sockets:
    handle.bind(("127.0.0.1", 0))
print(*(handle.getsockname()[1] for handle in sockets))
PY
)
token=$(openssl rand -hex 32)
password=$(openssl rand -hex 24)
origin="https://127.0.0.1:$tls_port"
db="postgresql://karera_fixture:$password@127.0.0.1:$pg_port/karera_test"
printf '%s\n' "$password" >"$work/pg-password"
initdb -D "$work/db" -U karera_fixture -A scram-sha-256 --pwfile="$work/pg-password" --no-locale -E UTF8 >/dev/null
rm -- "$work/pg-password"
pg_started=1
pg_ctl -D "$work/db" -l "$work/pg.log" -o "-h 127.0.0.1 -p $pg_port -c unix_socket_directories=''" -w start >/dev/null
FIXTURE_DB="$db" FIXTURE_DB_DIR="$work/db" node <<'JS'
const { Client } = require("pg");
(async () => {
  const client = new Client({ connectionString: process.env.FIXTURE_DB.replace(/\/karera_test$/, "/postgres"), ssl: false, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    const result = await client.query("select current_setting('data_directory') as directory");
    if (result.rows[0].directory !== process.env.FIXTURE_DB_DIR) throw Error("Unexpected local fixture database.");
    await client.query("create database karera_test");
  } finally { await client.end(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
JS

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 \
  -addext subjectAltName=IP:127.0.0.1 -keyout "$work/tls-key" -out "$work/tls-cert" >/dev/null 2>&1
app_env=(
  env -i "PATH=$PATH" "HOME=$work/home" "TMPDIR=$work" "LANG=${LANG:-C}"
  "DATABASE_URL=$db" "BETTER_AUTH_SECRET=$token" "BETTER_AUTH_URL=$origin"
  "NEXT_PUBLIC_APP_URL=$origin" "NEXT_TELEMETRY_DISABLED=1"
  "KARERA_DISPOSABLE_TEST_DB=1" "FIXTURE_ORIGIN=$origin" "FIXTURE_APP_PORT=$app_port"
  "FIXTURE_FETCH_LOG=$work/outbound"
)
"${app_env[@]}" node node_modules/drizzle-kit/bin.cjs migrate
"${app_env[@]}" node node_modules/next/dist/bin/next build --webpack >"$work/build.log" 2>&1

# Never allow external fetches. These scenarios also use synthetic job boards
# and outreach evidence at the HTTP boundary.
cat >"$work/block-fetch.cjs" <<'JS'
const { appendFileSync } = require("node:fs");
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== process.env.FIXTURE_ORIGIN && url.origin !== "http://127.0.0.1:" + process.env.FIXTURE_APP_PORT) {
    appendFileSync(process.env.FIXTURE_FETCH_LOG, "blocked external fetch\n");
    throw new Error("The disposable onboarding test does not permit external fetches.");
  }
  return original(input, init);
};
JS
fixtures=()
if [[ "$scenario" == job-matches || "$scenario" == draft-focus ]]; then
  fixtures=(--require "$web/scripts/career-agent-http-fixtures.cjs")
fi
"${app_env[@]}" node --require "$work/block-fetch.cjs" "${fixtures[@]}" node_modules/next/dist/bin/next \
  start -H 127.0.0.1 -p "$app_port" >"$work/next.log" 2>&1 &
next_pid=$!

# HTTPS preserves Better Auth's secure-cookie behavior. This loopback-only relay
# never forwards anywhere except the Next process above.
node --input-type=module - "$work" "$app_port" "$tls_port" "$token" >"$work/proxy.log" 2>&1 <<'JS' &
import https from "node:https";
import http from "node:http";
import { readFileSync } from "node:fs";
const [work, upstream, port, token] = process.argv.slice(2);
const host = "127.0.0.1:" + port;
https.createServer({ key: readFileSync(work + "/tls-key"), cert: readFileSync(work + "/tls-cert") }, (req, res) => {
  if (req.headers.host !== host || !req.url?.startsWith("/") || req.url.startsWith("//")) {
    res.writeHead(400).end(); return;
  }
  const proxy = http.request({
    hostname: "127.0.0.1", port: upstream, path: req.url, method: req.method,
    headers: { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-host": host, "x-forwarded-for": "127.0.0.1" },
  }, (incoming) => {
    const headers = { ...incoming.headers };
    if (req.url === "/api/ready") headers["x-karera-ui-fixture"] = token;
    res.writeHead(incoming.statusCode, headers);
    incoming.pipe(res);
  });
  proxy.on("error", () => res.writeHead(502).end());
  req.pipe(proxy);
}).listen(Number(port), "127.0.0.1");
JS
proxy_pid=$!
for attempt in {1..60}; do
  kill -0 "$next_pid" "$proxy_pid" 2>/dev/null || exit 1
  if curl -kfsS --noproxy '*' --max-time 2 "$origin/api/ready" -o /dev/null 2>/dev/null; then break; fi
  if ((attempt == 60)); then echo "Disposable onboarding app did not become ready." >&2; exit 1; fi
  sleep 0.5
done
KARERA_UI_FIXTURE_ORIGIN="$origin" KARERA_UI_FIXTURE_TOKEN="$token" TMPDIR="$work" \
  python3 "$ui/$scenario.py"
test ! -s "$work/outbound" || { echo "Unexpected off-fixture server fetch." >&2; exit 1; }
