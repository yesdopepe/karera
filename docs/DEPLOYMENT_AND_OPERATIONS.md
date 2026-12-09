# Local deployment and operations

This is a **local demo topology** for #14, not a hosted production release. It does not enable Gmail, ATS submissions, remote model calls, or hosted provisioning.

## Bring up the full demo

Requires a Docker engine, [Docker Compose v2](https://docs.docker.com/reference/cli/docker/compose/up/), and OpenSSL. Run from the repo root with ports 5432, 3000 and 8000 free:

```sh
infra/stack init
infra/stack up --build --wait
infra/stack ps -a
```

Use [the workspace](http://localhost:3000) for local email/password sign-in and the review-only demo. `localhost` matches the configured authentication origin. The web and operations worker share the DB service's network namespace to keep Postgres connections on true loopback; this does not add a TLS exception for remote hosts. The preference service is separate. Published ports are localhost-only; worker health is internal. Do not expose this topology publicly.

The stack has its own project name and database volume. `infra/stack init` creates an ignored permissions-0600 local file with randomly generated credentials. Repeat runs keep the file because the database password is tied to the volume. Set `KARERA_STACK_WEB_PORT` or `KARERA_STACK_PREFERENCE_PORT` in that file to override host defaults. Do not run the PostgreSQL-only project simultaneously on port 5432. `infra/stack down` retains data; only use `down --volumes` on a disposable project after deciding to discard it.

## Health, logs, and retries

- PostgreSQL must accept TCP connections before the one-shot container applies Drizzle migrations and initializes private application checkpoints. If migrations fail, web/worker do not start. Use `infra/stack ps -a` and inspect `infra/stack logs migrate` locally.
- Web liveness: `/api/health`. Readiness: `/api/ready` verifies the DB and required auth/conversation tables and returns a generic 503 otherwise. Preference liveness: `http://localhost:8000/health`.
- The operations worker is a **read-only observer**, not the issue #11 campaign worker. See `infra/stack logs worker` for aggregate failed workflow, message and application counts. It emits no row content or identifiers, and readiness requires a recent successful query.
- Observation retries after 15s, 30s, and at most 60s, then returns to 15s after recovery. It never retries application submissions or emails. Do not retry ambiguous provider outcomes, since acceptance is not known.
- Keep logs private; avoid proxy logging of auth callback query strings and do not share raw Compose configuration, which expands credentials.

## Back up and verify a restore

Use only on the local Compose project. Restore only your own trusted backups. Archives may contain candidate records and encrypted tokens; protect them and never attach them to GitHub or CI artifacts.

```sh
umask 077
archive="$(mktemp ./karera-backup.XXXXXXXX.dump)"
infra/stack exec -T postgres karera-db-maintenance backup >"$archive" &&
infra/stack exec -T postgres karera-db-maintenance restore-check <"$archive"
```

Delete an incomplete archive if backup fails. The restore check creates an empty disposable database, restores the logical archive transactionally, verifies app/auth migrations and private checkpoint tables, then drops only that temporary database. It does not overwrite the live database. Hosted backups need independent verification, roles, retention, encryption, and a separate recovery target.

## Optional Google OAuth test setup

Google credentials are not required for the demo. For a separate Google test project, [create an OAuth Web client](https://developers.google.com/identity/protocols/oauth2/web-server), configure consent-screen test users, and register the exact origin and callback (e.g. `http://localhost:3000/api/auth/callback/google`). Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the web service only using an untracked local Compose override or Preview secrets. Keep Gmail credentials unset. Match the Better Auth origin, verify the returned session using the test identity, and remove temporary credentials afterward. This documents setup; no live OAuth test was run.

For hosted Preview, keep deployment protection and use a separate DB with reviewed migration permissions. Verify auth and migrations on that exact database before enabling associated features. See [demo runbook](./CLASS_DEMO_RUNBOOK.md), [auth](./auth.md), and [resumable applications](./RESUMABLE_APPLICATION_AGENT.md).
