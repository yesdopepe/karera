# Running Karera

Karera has four parts: PostgreSQL, the web app, a worker for everything that takes time, and a small Python service for job preferences.

## On your computer, without Docker

You need Node 22.14 or newer, pnpm 10.22 and, for preference questions, Python 3.11 or newer.

```sh
pnpm install
pnpm start:all
```

Open <http://localhost:3000>. The command starts its own PostgreSQL in `.karera-db` at the top of the repository, applies migrations, builds the web app and starts all four parts. Press Ctrl+C once to stop them in order.

| Command | What it does |
|---|---|
| `pnpm start:all` | Builds when needed and starts everything. Add `--build` to build again. |
| `pnpm dev:all` | The same with the development server, which shows changes at once. |
| `pnpm db:dev` | Only the database. |
| `pnpm db:migrate` | Only the migrations, on `DATABASE_URL`. |

Settings come from `apps/web/.env`. [`.env.example`](../.env.example) explains each one. When `DATABASE_URL` names another computer, the command uses it as it is and never migrates it. To use other ports, add `--port 3100` for the web app, and set `KARERA_WORKER_PORT` (3101), `KARERA_PREFERENCE_PORT` (8000) or `KARERA_DEV_DB_PORT` (5432). `pnpm db:dev --reset` deletes the local data.

Filling in application forms needs a browser. Set `KARERA_BROWSER_CHANNEL=chrome` to use the installed Chrome, or run `pnpm --filter @karera/web exec playwright install chromium` once.

## With Docker Compose

You need Docker with Compose v2, and OpenSSL. Ports 3000, 5432 and 8000 must be free.

```sh
infra/stack init
infra/stack up --build --wait
```

`init` writes random passwords to `.env.compose.local`, which Git ignores. Keep that file as long as you keep the data. Add optional settings there, for example `KARERA_ASSISTANT_TOGETHER_API_KEY`. Without them, nothing is sent to a model, by email or to an employer.

- Web, worker and migrations share the database's network, so the connection stays on the computer. All ports are open to this computer only. Do not expose this setup to the internet.
- The images are pinned by digest and run without root. The worker image has its own Chromium. The preference service has a read-only disk.
- `infra/stack down` keeps the data. `infra/stack down --volumes` deletes it.

This setup runs in the **Container stack** workflow on GitHub.

## Is it working?

| Part | Address | Meaning |
|---|---|---|
| Web | `/api/health` | The process is running |
| Web | `/api/ready` | It reaches a migrated database |
| Worker | `:3101/health`, `:3101/ready` | Ready means it reaches the database and takes jobs. The answer counts failed work. |
| Preference service | `:8000/health` | The process is running |

The worker answers on its own computer only. In Compose, use `infra/stack exec worker node -e "fetch('http://127.0.0.1:3101/ready').then(r=>r.text()).then(console.log)"`.

Logs are one JSON object per line, without names, addresses, message text or secrets. The worker writes `failed_work_totals` whenever the counts change.

## When something fails

- **Jobs** are tried again with growing pauses, up to a limit per kind. After that they count as failed.
- **Emails and applications** are never repeated after an unclear result, because the first try may have arrived. Karera asks the person to check.
- **Stopping** the worker lets a running email or form finish, for up to 30 seconds. Work that was cut off is marked as unclear, not repeated.
- **Migrations** run once at a time, even when two copies start together. If they fail, the web app and worker do not start.

Every night at 03:30 (UTC) the worker deletes data that is past its date: contacts after 90 days, activity after a year, closed approvals after 30 days and usage counts after two days. The numbers are in `apps/web/server/account/purge.ts`.

## Backups

```sh
umask 077
infra/stack exec -T postgres karera-db-maintenance backup > karera-backup.dump
infra/stack exec -T postgres karera-db-maintenance restore-check < karera-backup.dump
```

The second command restores into a temporary database and removes it again. A backup contains personal data: keep it encrypted, and delete it when a person asks to be forgotten.

## On a server

- Use HTTPS. Set `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` to the public address. Karera then marks cookies as secure and asks browsers to stay on HTTPS.
- A database on another computer needs TLS. `DATABASE_SSL_CA_BASE64` accepts a private certificate authority.
- Set `AUTH_TRUSTED_IP_HEADER` only to a header that your proxy always overwrites.
- Give migrations their own database user through `DATABASE_MIGRATION_URL`.
- Run one worker. More are safe for data, but each needs memory for the search model and a browser.

## On Vercel

[`vercel.json`](../vercel.json) describes all parts in one project, so they always run the same version:

| Part | How it runs |
|---|---|
| Web app | A service. The production build applies migrations first, and stops when they fail. |
| Preference service | A second service. It has no public address, only the web app reaches it. |
| Worker | A daemon, built from the same Dockerfile as the Compose setup. It runs in production only. |
| PostgreSQL | Not on Vercel. For example Supabase, near the region in `vercel.json`. |

1. Import the repository as a new project. Keep the root directory empty, because the parts share files.
2. Add the settings from [`.env.example`](../.env.example) for production. For Supabase, `DATABASE_URL` is the transaction pooler (port 6543), `DATABASE_MIGRATION_URL` the session pooler (port 5432), and `DATABASE_SSL_CA_BASE64` its certificate, both addresses without the part after `?`. Leave out `PREFERENCE_SERVICE_URL`, `KARERA_BROWSER_CHANNEL` and `KARERA_MODEL_DIR`: Vercel or the image sets them.
3. Deploy. Every push to `main` deploys again. Other branches do not, because they would share the real data.
4. Open `/api/ready`, then look for `worker_ready` in the logs.

On the free plan the worker uses up its monthly memory quota after about nine days of running. It then stops until the next month: pages and the chat still work, but new research, emails, applications and job updates wait. Set its instances to 0 in the dashboard when nobody needs it.

Google sign-in and Gmail are described in [auth.md](auth.md) and [CAMPAIGNS.md](CAMPAIGNS.md).

## Tests

| Command | What it checks |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | Code and unit tests |
| `pnpm e2e` | The real product in a browser. Starts everything itself on a new database. |
| `pnpm --filter @karera/web e2e:visual` | Every main screen: pictures, layout, console and accessibility |
| `pnpm test:evaluation` | The evaluation tools, on Windows and Linux |
| `pnpm docs:check` | Every relative link in the documents |

### Tests that need a database

`pnpm test` skips them, because they write and delete rows. GitHub runs them for every pull request. To run them here, start `pnpm db:dev` in one terminal. It also makes an empty `karera_test` database. In a second terminal (macOS, Linux or Git Bash):

```sh
cd apps/web
export DATABASE_URL=postgresql://karera:karera@127.0.0.1:5432/karera_test
export KARERA_DISPOSABLE_TEST_DB=1 KARERA_ONBOARDING_TEST_DB_PORT=5432
export KARERA_RUN_ONBOARDING_STORE_TEST=1 KARERA_RUN_RESUME_STORE_TEST=1 KARERA_RUN_CHECKPOINT_TEST=1
export BETTER_AUTH_URL=http://localhost:3000 NEXT_PUBLIC_APP_URL=http://localhost:3000 BETTER_AUTH_SECRET=local-test-only-secret-0123456789abcdef
pnpm db:migrate
pnpm exec vitest run --no-file-parallelism postgres
```

Never point `DATABASE_URL` here at a database with real data.

The browser tests can run in parts at the same time after one `pnpm --filter @karera/web build`. Set `KARERA_E2E_WEB=production`, and give every part its own `KARERA_E2E_RESULTS` folder and its own ports: `KARERA_E2E_PORT`, `KARERA_E2E_WORKER_PORT`, `KARERA_E2E_PREFERENCE_PORT`, `KARERA_E2E_MODEL_PORT` and `KARERA_E2E_DB_PORT`.

To add a browser test, put a file in `apps/web/e2e/specs` and import `test` from `../support/test`. Ask for `person` to start signed in.

### Accepting a changed screen

Pictures are compared on one system only, because fonts differ. When a change is intended:

```sh
gh workflow run visual.yml --ref your-branch -f record=true
gh run download <run id> --name baselines --dir apps/web/e2e/visual/baselines
git diff --stat
```

Look at every changed picture before you commit it. Add a new screen to the list in `apps/web/e2e/visual/screens.spec.ts`. Until the first pictures are committed, the workflow only runs the other checks.
