# Read-only Preview evidence (#16)

Use a trusted server-side runner with the reviewed checkout at the exact deployed
commit. This is a manual diagnostic, **not** an API route, a build step, or a
migration command. Do not copy deployment secrets into a shell, ticket or log.

From `apps/web` after the frozen workspace install:

- Offline tests: `node --import tsx --test scripts/preview-schema-evidence.node.mjs`.
- Authorized Preview only: `node --import tsx scripts/preview-schema-evidence.mjs`.

The runner must already have [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)
(`VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, `VERCEL_GIT_COMMIT_REF`,
`VERCEL_GIT_COMMIT_SHA`, `VERCEL_URL`, and `VERCEL_BRANCH_URL`), runtime auth
configuration and the runtime `DATABASE_URL`. Both Vercel environment fields
must be the built-in `preview`, not a custom environment. Set non-secret pins
independently:

| Pin | Source |
| --- | --- |
| `KARERA_EXPECTED_PREVIEW_BRANCH` and `KARERA_EXPECTED_PREVIEW_SHA` | Reviewed Git branch and full deployed commit. |
| `KARERA_EXPECTED_PREVIEW_DEPLOYMENT_HOST` | The exact unique hostname of that commit's Ready deployment in the authorized Vercel project. |
| `KARERA_EXPECTED_PREVIEW_BRANCH_HOST` | The exact approved stable Git branch alias. Check in Vercel that this alias currently points to the same deployment before running. |
| `KARERA_EXPECTED_PREVIEW_PROJECT_REF` | Dedicated Supabase test project settings. |

Give the two Vercel pins as distinct bare lowercase hostnames, not URLs,
paths or ports. Never derive the pins from the values under test or override
Vercel's system variables. The diagnostic rejects non-Preview executions,
missing or mismatched branch, commit and hostname pins, and nonmatching
Supabase hosts, users, database names or ports. It uses the runtime TLS
parser, never the migration URL.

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
These fields are omitted if the target is rejected. A zero exit requires the
exact ledger and both origin checks. This diagnostic does not request either
hostname, so it cannot show where the alias actually routes or prove schema
integrity, browser access, or a signed-in session. Rehearse separately through
normal Vercel protection at the approved stable alias with an existing synthetic
test account: sign in, visit the assistant, refresh and sign out. No employer
submissions, email, or real profiles.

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
