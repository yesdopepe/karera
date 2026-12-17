# Karera

Karera is a conversational career assistant. It helps you search supported job boards, prepare answers for application review, check selected official sources and careers links, and prepare outreach drafts for supported ikas topics. It does not discover or verify personal contacts, send email, or submit applications.

Optional [contextual drafts](docs/APPLICATION_AGENT.md) let signed-in applicants request source-backed answers to unresolved work questions on Greenhouse and Lever. This is a separate, opt-in Together integration.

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

Prerequisites: Node 22+, pnpm 10.22+, Python 3.11+, Docker.

```bash
cp .env.example .env
pnpm install
docker compose -f infra/docker-compose.yml up -d
pnpm dev
```

For the full local Compose demo (web, operations observer, preference service, PostgreSQL), see the [deployment runbook](./docs/DEPLOYMENT_AND_OPERATIONS.md).

Preference service:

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

## Signed-in career workspace

Sign in and open `/account/assistant`. Start in the conversation, open filtered job results, and pick a supported Greenhouse or Lever posting to review. You can move between job results, applications, approved profile details, and source-backed outreach without clearing the conversation. The standalone review URLs still work.

Greenhouse confirmations are temporary and rechecking clears them. Supported application answers are prepared for copying, not sent to employers. Source-backed outreach reviews do not send or schedule email. Live controlled delivery, expanded contact research, general application automation and the full proposal evaluation remain open.

For the tool loop and authority boundaries, see [Career agent architecture](./docs/CAREER_AGENT_ARCHITECTURE.md).

