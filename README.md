# Karera

Karera is a career assistant you talk to. It finds jobs that fit you, fills in application forms and writes emails to companies from facts it can show you. You approve everything before it leaves Karera.

## Project goals

- Active preference learning with expected information gain
- Evidence-grounded company/contact research and cold email drafting
- Gmail campaign sending with explicit human approval and configurable follow-ups
- Controlled Greenhouse/Lever application automation
- Reproducible offline evaluation for preference learning, evidence support, and ATS form filling

## Planned stack

- Next.js + tRPC
- PostgreSQL + pgvector + Drizzle
- Better Auth
- LangGraph.js
- FastAPI preference-learning service
- pg-boss worker
- Gmail API
- Playwright adapters for Greenhouse / Lever
- Docker Compose, Vitest, k6

## Repository layout

- `apps/web` — Next.js product UI
- `packages/contracts` — shared cross-boundary contracts
- `packages/outreach-core` — evidence, approval, allowlist, and controlled-send primitives
- `services/preference-service` — FastAPI preference-learning boundary
- `infra` — local infrastructure
- `docs` — proposal, diagrams, plans, ADRs, mockups, and traceability
- `scripts` — executable project/demo helpers

## Quickstart

Prerequisites: Node 22+, pnpm 10.22.0, and Docker. Start Docker Desktop first on Windows.

1. Run `pnpm install --frozen-lockfile` and `docker compose -f infra/docker-compose.yml up -d --wait postgres` from the repo root.
2. Copy `.env.example` to `apps/web/.env` on a fresh setup (`Copy-Item .env.example apps/web/.env` in PowerShell). Don't overwrite an existing file. Run `node -p "require('node:crypto').randomBytes(32).toString('hex')"` and use the result as the value of `BETTER_AUTH_SECRET` in that file.
3. Set these local values in `apps/web/.env`. Make sure neither database URL points to a hosted database before running migrations.

```dotenv
DATABASE_URL=postgresql://karera:karera@localhost:5432/karera
DATABASE_MIGRATION_URL=postgresql://karera:karera@localhost:5432/karera
BETTER_AUTH_URL=http://localhost:3000
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

4. Run `pnpm --filter @karera/web db:migrate` and `pnpm dev`. Check [readiness](http://localhost:3000/api/ready), then [open Karera](http://localhost:3000/account/assistant) and create a local account.

**Set up the assistant.** Add your server-only `KARERA_ASSISTANT_TOGETHER_API_KEY` to the same ignored file and restart. Without a key the chat says that the assistant is not set up, and the buttons and pages still work. Never commit a key or paste it into a chat.

For the full local Compose demo (web, operations observer, preference service, PostgreSQL), see the [deployment runbook](./docs/DEPLOYMENT_AND_OPERATIONS.md).

Preference service, needed for the questions on the Jobs page (Python 3.11+):

```bash
cd services/preference-service
python -m venv .venv
source .venv/bin/activate
pip install -e .
uvicorn app.main:app --reload --port 8000
```

The outreach safety slice has no third-party runtime dependency and can be tested immediately:

```bash
node --test packages/outreach-core/test/outreach.test.js
node scripts/demo-outreach.mjs test@example.com
```

See [docs/EARLY_DEMO.md](./docs/EARLY_DEMO.md) for the 3 December validation flow and [docs/PROJECT_PLAN.md](./docs/PROJECT_PLAN.md) for the full delivery plan.

## Use it

Sign in and write what you want, in English or Turkish. Karera searches real job postings, asks what you prefer, fills in application forms, researches companies and writes emails. Every step is listed with its result and sources.

Nothing leaves Karera by itself. An application or a campaign opens beside the chat, and only its own button approves exactly what it shows. See [how the assistant works](./docs/ASSISTANT.md).
