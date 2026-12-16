# Read-only Preview evidence (#16)

Use a trusted server-side runner with the reviewed checkout at the exact deployed
commit. This is a manual diagnostic, **not** an API route, a build step, or a
migration command. Do not copy deployment secrets into a shell, ticket or log.

From `apps/web` after the frozen workspace install:

- Offline tests: `node --import tsx --test scripts/preview-schema-evidence.node.mjs`.
- Authorized Preview runner, no network: `node --import tsx scripts/preview-schema-evidence.mjs --preflight`.
- Authorized Preview ledger read, **only after preflight**: `node --import tsx scripts/preview-schema-evidence.mjs`.

Before replay, record the current protected branch alias's deployment ID and
full commit as the recovery reference. After any deployment quota hold clears,
confirm the reviewed full SHA passed CI. In Vercel, verify the correct team and
project, **READY** deployment, built-in **Preview** target (not Production or
a custom environment), matching Git branch/SHA, and the stable alias assigned
to that deployment. A null API target by itself is not enough. Stop if any
check is missing, stale or ambiguous. Never advance a branch or deploy from
this diagnostic.

The runner must already have [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)
(`VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, `VERCEL_GIT_COMMIT_REF`,
`VERCEL_GIT_COMMIT_SHA`, `VERCEL_PROJECT_ID`, `VERCEL_DEPLOYMENT_ID`,
`VERCEL_URL`, and `VERCEL_BRANCH_URL`), runtime auth
configuration and the runtime `DATABASE_URL`. Both Vercel environment fields
must be the built-in `preview`, not a custom environment. Set non-secret pins
independently:

| Pin | Source |
| --- | --- |
| `KARERA_EXPECTED_PREVIEW_BRANCH` and `KARERA_EXPECTED_PREVIEW_SHA` | Reviewed Git branch and full deployed commit. |
| `KARERA_EXPECTED_PREVIEW_VERCEL_PROJECT_ID` | Approved Vercel project ID (`prj_…`), not the Supabase reference. |
| `KARERA_EXPECTED_PREVIEW_DEPLOYMENT_ID` | Ready deployment ID (`dpl_…`) for that reviewed SHA and alias. |
| `KARERA_EXPECTED_PREVIEW_DEPLOYMENT_HOST` | The exact unique hostname of that commit's Ready deployment in the authorized Vercel project. |
| `KARERA_EXPECTED_PREVIEW_BRANCH_HOST` | The exact approved stable Git branch alias. Check in Vercel that this alias currently points to the same deployment before running. |
| `KARERA_EXPECTED_PREVIEW_PROJECT_REF` | Dedicated Supabase test project settings. |

Give the two Vercel pins as distinct bare lowercase hostnames, not URLs,
paths or ports. Never derive the pins from the values under test or override
Vercel's system variables. The diagnostic rejects non-Preview executions,
missing or mismatched project, deployment, branch, commit or hostname pins,
and nonmatching Supabase hosts, users, database names or ports. It uses the runtime TLS
parser, never the migration URL.

The preflight uses the runtime configuration parsers without connecting.
`preflight: true` with `ledgerChecked: false` is **not** schema or session
evidence. Both commands reject stale auth base origins, even if another
setting trusts both hosts. Invalid arguments stop before any ledger read.

The query reads only the Drizzle ledger in a read-only transaction with a
three-second statement timeout and rollback. `verified: false` means the target
could not be verified or the ledger could not be read; it is not proof of missing
migrations. A successful read compares each journal timestamp and SHA-256 of
its SQL bytes. Missing entries are `missing`, changed or duplicate entries are
`different`, and unknown timestamps set `unexpected: true`. A historical SQL
edit can explain a difference. Investigate separately; do not rewrite the
ledger or rerun migrations from this result.

`authConfigValid` means the app's config parser succeeded;
`authAcceptsDeploymentOrigin` and `authAcceptsBranchOrigin` check that parser's
trusted origins for the exact unique and stable HTTPS origins, respectively.
`authBaseUrlPinned` requires the effective auth base origin to equal one of
those two HTTPS origins. These fields are omitted if the target is rejected.
A successful ledger run requires the exact ledger and all auth checks.
This diagnostic does not request either hostname, so it cannot show where the alias actually routes or prove schema
integrity, browser access, or a signed-in session. Rehearse separately through
normal Vercel protection at the approved stable alias with an existing synthetic
test account: confirm signed-out access redirects to sign-in, sign in, visit
`/account/assistant`, refresh, sign out and confirm the redirect again. No
employer submissions, emails, model prompts or real profiles.

Recheck the alias assignment after the session. Record UTC time, full SHA,
deployment ID and separate pass/fail/not-run results for preflight, ledger and
browser session. Retain only redacted outputs, never cookies or browser state.
If the alias moved, discard the mixed-build result. On failure, stop and keep
the previous protected deployment as the recovery reference. Any rollback
requires separate authorization; do not promote to Production, force-push,
disable protection, or change the database.

## Optional disposable PostgreSQL rehearsal

On a non-root Unix runner with `initdb` and `pg_ctl` on PATH, run from
`apps/web` after the frozen install:

```sh
KARERA_LOCAL_LEDGER_REHEARSAL=1 node --import tsx --test scripts/preview-schema-evidence.postgres.node.mjs
```

The rehearsal creates and removes a private fixture subdirectory in the OS
temporary directory. If the default volume is low on space, set `TMPDIR` to an
existing writable directory on a local volume before running the command.

The test starts a fresh SCRAM-authenticated cluster on a free `127.0.0.1` port,
then verifies that it reached that exact cluster before any fixture writes. It never uses `DATABASE_URL` or Vercel variables. It applies
the checked-in migrations there, then calls the same ledger inspector and
checks exact, missing, changed, duplicate, unexpected and unavailable cases.
It also observes PostgreSQL's read-only transaction, timeout, search path and
rollback. Only the test harness mutates its own disposable ledger; the shipped
diagnostic remains read-only. A passing local rehearsal is not hosted schema,
auth, or alias evidence.
