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
then warm each route once. Only subsequent GETs of `/api/health`, `/api/ready`
and `/account/assistant` are measured. The checks confirm app/database
readiness, the signed-in message box, and that the page contains
the current identity but not its peers. No chat, employer, model, or email
request runs. Registration/sign-in and warmup are outside the measured phase;
the disposable cluster is removed afterward. No emails or cookies are printed.

Each of the three loops makes one request at a time, with five iterations and a
one-second pause between iterations. The measured phase has a 20-second overall
deadline and a 2.5-second per-request timeout. A successful run emits a small
JSON summary with 45/45 checks and the nearest-rank p95 for each route, requiring
15 samples and a p95 below 500 ms on health/readiness and 1,000 ms on the rendered
chat. With 15 samples per endpoint this is a smoke guard,
not a capacity benchmark or an apples-to-apples comparison to the k6 baseline.

## The product scenario

[product-run.mts](product-run.mts) measures what a signed-in person does most: sign in, search jobs, open the jobs page, get and answer a preference question, and list campaigns. It starts its own database, preference service and web server on this computer, with 5,000 invented postings and 20 campaigns for each of 8 invented people. Afterwards it removes them. There is no worker, model, employer or email in it, so a question always comes from the built-in list.

```sh
cd apps/web
npx tsx ../../evaluation/load/product-run.mts --output ../../evaluation/load/product-results.json
```

It needs a production build, Python with the preference service packages, and free ports 39175, 39176 and 39178. With `--k6` it uses k6 and [product.js](product.js) instead of [product.mjs](product.mjs), with the same requests, checks and limits. After a warm-up, eight people sign in one after another and then do ten rounds together, half a second apart. Eight is the most the sign-in limit allows in a minute from one address.

| Request | Requests | 95% must be faster than |
| --- | --- | --- |
| Sign in | 8 | 1,000 ms |
| Job search, `GET /api/v1/jobs` | 80 | 800 ms |
| Jobs page | 80 | 1,500 ms |
| Next preference question | 80 | 1,500 ms |
| Answer it and learn from it | 80 | 1,500 ms |
| Campaign list, `GET /api/v1/campaigns` | 80 | 500 ms |
| Campaigns page | 80 | 1,000 ms |

The limits are in [product-budget.json](product-budget.json) and were set before any run. One wrong answer also fails the run, for example a campaign of another person.

On 2026-12-24 the scenario ran on the production build, on a Windows computer with 16 threads and Node 22. All 488 answers were correct and every route stayed inside its limit. 95% of the requests were faster than: sign in 232 ms, job search 260 ms, Jobs page 291 ms, next question 264 ms, answer 302 ms, campaign list 84 ms, Campaigns page 129 ms. [Full result](product-results.json). A run just before gave similar times. The load came from the same computer, so this says nothing about a server on the internet. The k6 version has never been run, because k6 is not installed on the computer used.

```sh
node --test evaluation/load/product.test.mjs
```
