# Karera

Karera is a career assistant you talk to. It finds jobs that fit you, fills in application forms and writes emails to companies from facts it can show you. You approve everything before it leaves Karera.

## Project goals

- Active preference learning with expected information gain
- Evidence-grounded company/contact research and cold email drafting
- Gmail campaign sending with explicit human approval and configurable follow-ups
- Controlled Greenhouse/Lever application automation
- Reproducible offline evaluation for preference learning, evidence support, and ATS form filling

## Stack

- Next.js + tRPC
- PostgreSQL + pgvector + Drizzle
- Better Auth
- LangGraph.js
- FastAPI preference-learning service
- pg-boss worker
- Gmail API
- Playwright adapters for Greenhouse / Lever
- Docker Compose, Vitest, Playwright

## Repository layout

- `apps/web`: the web app, its API, the worker and the browser tests
- `packages/contracts`: shared input and output shapes
- `services/preference-service`: the Python service that learns job preferences
- `infra`: container images and Docker Compose
- `evaluation`: measurements of preference learning, outreach and form filling
- `docs`: guides, decisions, plans and reports

## Quickstart

You need Node 22.14 or newer, pnpm 10.22 and, for preference questions, Python 3.11 or newer. Docker is not needed.

```sh
pnpm install
pnpm start:all
```

Open <http://localhost:3000> and create an account. The command starts a private PostgreSQL, applies migrations, and starts the web app, the worker and the preference service. While you change code, use `pnpm dev:all`.

Optional settings go in `apps/web/.env`; [`.env.example`](./.env.example) explains each one. Without it, Karera makes a local signing secret for you. [Running Karera](./docs/DEPLOYMENT_AND_OPERATIONS.md) covers Docker Compose, health checks, backups and tests.

**Set up the assistant.** Add your server-only `KARERA_ASSISTANT_TOGETHER_API_KEY` to the same ignored file and restart. Without a key the chat says that the assistant is not set up, and the buttons and pages still work. Never commit a key or paste it into a chat.

The API is described at `/docs/api`. [The security checklist](./docs/SECURITY_CHECKLIST.md) lists what is protected and the test for each rule. [The project plan](./docs/PROJECT_PLAN.md) has the goals and dates.

## Use it

Sign in and write what you want, in English or Turkish. Karera searches real job postings, asks what you prefer, fills in application forms, researches companies and writes emails. Every step is listed with its result and sources.

Nothing leaves Karera by itself. An application or a campaign opens beside the chat, and only its own button approves exactly what it shows. See [how the assistant works](./docs/ASSISTANT.md).
