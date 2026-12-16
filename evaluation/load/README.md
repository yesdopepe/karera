# Local k6 smoke · issue #15

This checks a running production build of Karera with a newly migrated, empty PostgreSQL cluster. It does not measure hosted capacity, signed-in workflows, application filling, model latency or email delivery.

## Reproduce

Use a non-root Linux shell with Bash, Node.js 24, pnpm 10.22, Git, tar, PostgreSQL 17 (`initdb` and `pg_ctl` on PATH) and [Grafana k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) 2.4.0. Keep loopback ports 39175 and 39176 free. From the repository root:

```sh
pnpm install --frozen-lockfile
bash evaluation/load/reproduce.sh
```

Without a flag the runner selects the anonymous k6 scenario. It resolves HEAD once, prints its full SHA, and extracts both the **committed app and measurement script at that SHA**. Uncommitted app or scenario edits are not measured; an edited runner itself is refused. It copies installed workspace dependencies to temporary storage, isolates environment variables, generates disposable authentication material and starts both services on 127.0.0.1. No API keys, seeded users, external targets, proxy configuration or live database are needed. Both services stop on exit. Run only the wrapper, not k6 directly.

## What counts as a pass?

Two untimed preflight GETs warm health and readiness. Three [virtual users](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/per-vu-iterations/) then complete five iterations each, pausing one second after every three GETs. Redirects are disabled. The k6 phase has a 15-second hard limit; installation, build and service startup are separate.

| Route | Expected result |
| --- | --- |
| `/api/health` | 200, status `ok`, service `karera-web` |
| `/api/ready` | 200, status and database both `ready` (schema query) |
| `/account` | 307 to `/sign-in` without a session |

[Thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/) require all 15 iterations, 15 requests per route, no failed requests, every response check passing and p95 HTTP duration below 500 ms **on each route**. The limit is a local regression guard, not a production SLO. With only 15 samples per endpoint, small timing differences are not evidence of improvement.

## Recorded run · 2026-12-14

[Captured k6 summary and tool versions](local-k6.txt), app revision `55d6b0219291d9df9f41d81e93a3edcede64e7db`, Linux x86-64. The real local app passed 45/45 checks, zero failed HTTP requests, 7.57 requests/s. HTTP p95 was **255.51 ms overall**: health 304.44 ms, readiness 236.94 ms, signed-out account 86.65 ms. This is a single shared-machine smoke run, not a sustained throughput benchmark or a timing result on newer main. Retain the full wrapper output with the SHA and tool versions when reporting a new run. The offline provenance test below validates source selection, not capacity or response times.

```sh
node --test evaluation/load/provenance.test.mjs
```

## Authenticated supplement · local only

The original k6 baseline remains unchanged. To also time real signed-in route
renders, run the same wrapper with **`--signed-in`**. This mode uses the existing
Node.js 24 prerequisite rather than k6; the PostgreSQL and build prerequisites
still apply.

    bash evaluation/load/reproduce.sh --signed-in

The wrapper starts its own fixed loopback app and empty disposable database.
Three unique synthetic identities register and sign in through the real handler,
then warm each route once. Only subsequent GETs of `/api/health`, `/api/ready`,
`/account` and `/account/assistant` are measured. The checks confirm app/database
readiness, the signed-in assistant composer, and that the account HTML contains
the current identity but not its peers. No chat, employer, model, or email
request runs. Registration/sign-in and warmup are outside the measured phase;
the disposable cluster is removed afterward. No emails or cookies are printed.

Each of the three loops makes one request at a time, with five iterations and a
one-second pause between iterations. The measured phase has a 20-second overall
deadline and a 2.5-second per-request timeout. A successful run emits a small
JSON summary with 60/60 checks and the nearest-rank p95 for each route, requiring
15 samples and a p95 below 500 ms on health/readiness and 1,000 ms on the rendered
account/assistant routes. With 15 samples per endpoint this is a smoke guard,
not a capacity benchmark or an apples-to-apples comparison to the k6 baseline.
