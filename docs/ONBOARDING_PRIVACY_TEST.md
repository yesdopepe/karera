# Onboarding search preference integration test

GitHub Actions runs the owner/isolation test after migrations against the web
job's disposable PostgreSQL service. The test accepts that service only when
both `CI=true` and `GITHUB_ACTIONS=true` and the endpoint is exactly
`127.0.0.1:5432/karera`.

To run it locally, create and migrate a fresh loopback database named
`karera_test` using a non-shared port, and set `DATABASE_URL` in your shell
to the DSN for that same disposable instance. Use the literal IPv4 loopback
address, an explicit port, fixture-only URL-safe user/password values, and no
URL query or fragment. Run outside GitHub CI and match the separately pinned
port below to your local instance.

```sh
KARERA_DISPOSABLE_TEST_DB=1 KARERA_RUN_ONBOARDING_STORE_TEST=1 \
  KARERA_ONBOARDING_TEST_DB_PORT=36655 \
  pnpm --filter @karera/web exec vitest run app/account/onboarding/persistence.postgres.test.ts
```

This is an action and database integration test with synthetic session
identities, not a browser test. It verifies explicit save/removal, account
isolation, preservation of approved facts and unrelated profile fields, and
that the generic profile API neither returns nor accepts the private
preference namespace. No model, email, file upload, or hosted database is used.
