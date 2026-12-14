# Read-only Preview evidence (#16)

Use a trusted server-side runner with the reviewed checkout at the exact deployed
commit. This is a manual diagnostic, **not** an API route, a build step, or a
migration command. Do not copy deployment secrets into a shell, ticket or log.

From `apps/web` after the frozen workspace install:

- Offline tests: `node --import tsx --test scripts/preview-schema-evidence.node.mjs`.
- Authorized Preview only: `node --import tsx scripts/preview-schema-evidence.mjs`.

The runner must already have Vercel Preview system variables (including
`VERCEL_ENV`, `VERCEL_GIT_COMMIT_REF`, `VERCEL_GIT_COMMIT_SHA`, `VERCEL_URL`),
runtime auth configuration and the runtime `DATABASE_URL`. Independently pin
`KARERA_EXPECTED_PREVIEW_BRANCH`, `KARERA_EXPECTED_PREVIEW_SHA` (full commit), and
`KARERA_EXPECTED_PREVIEW_PROJECT_REF` from the reviewed PR and dedicated test
project settings. Never derive pins from the values under test or override
Vercel's system variables. The check rejects non-Preview, mismatched pins, and
nonmatching Supabase hosts, users, database names or ports. It uses the runtime
TLS parser, never the migration URL.

The query reads only the Drizzle ledger in a read-only transaction with a
three-second statement timeout and rollback. `verified: false` means the target
could not be verified or the ledger could not be read; it is not proof of missing
migrations. A successful read compares each journal timestamp and SHA-256 of
its SQL bytes. Missing entries are `missing`, changed or duplicate entries are
`different`, and unknown timestamps set `unexpected: true`. A historical SQL
edit can explain a difference. Investigate separately; do not rewrite the
ledger or rerun migrations from this result.

`authConfigValid` means the app's config parser succeeded;
`authAcceptsDeploymentOrigin` checks the unique deployment URL against its
trusted origins. These fields are omitted on target rejection. A zero exit
requires exact ledger and origin checks. This does not prove schema integrity,
browser access, or a signed-in session. Rehearse separately through normal
Vercel protection with an existing synthetic test account, visit the assistant,
refresh and sign out. No employer submissions, email, or real profiles.
