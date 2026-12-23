# Karera

Karera is a conversational career assistant. Search supported job boards, review application answers, and prepare evidence-backed outreach without contacting an employer. Some integrations are available only on a configured protected Preview. Nothing here sends email or submits an application.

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

**Enable the model.** Add your server-only `KARERA_ASSISTANT_TOGETHER_API_KEY` to the same ignored file and restart. New setups use `KARERA_ASSISTANT_MODE=auto`. If you copied an older template, change `deterministic` to `auto`. The default for supported chat search is [Qwen3.5 9B on Together](https://www.together.ai/models/qwen3-5-9b). Without a key, local sign-in and built-in search still work; they are not model responses. Don't commit or paste keys into chat.

New local templates also enable the CV review controls once the key is present. Existing setups need `KARERA_APPLICATION_AGENT=together`, `KARERA_CHAT_CV_EXCERPT=1`, and `KARERA_JOB_RANKING=1` to try the full review flow. These are not permission to share a CV or send anything.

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

## Signed-in career workspace

Sign in and open `/account/assistant`. Start in the conversation, open filtered job results, and pick a supported Greenhouse or Lever posting to review. You can move between job results, applications, approved profile details, and source-backed outreach without clearing the conversation. The standalone review URLs still work.

Greenhouse confirmations are temporary and rechecking clears them. Supported application answers are prepared for copying, not sent to employers. Source-backed outreach reviews do not send or schedule email. Live controlled delivery, expanded contact research, general application automation and the full proposal evaluation remain open.

### Try the CV-to-application flow

Use the configured local setup above or a **protected Preview with CV attachment, ranking and Together configured**. Being on `main` alone does not enable a hosted feature. For a smoke test, use a fictional résumé with one project contribution and two concrete skills. Do not use a real applicant's file.

1. In the same signed-in assistant tab, attach the sample CV. Preview the excerpt and choose explicitly whether to share it with Together for extraction. Select only supported facts and choose **Approve facts for this tab**.
2. Confirm a role, location or remote-work preference, then choose **Rank openings with Together AI** separately. Review listing citations and the unknowns; the results indicate relevance, not eligibility. If no openings match, **Broaden search** returns to the preference without automatically ranking again.
3. Open **Review application** for a supported listing in the same tab. If unresolved work questions qualify for drafting, open **Draft answers with approved facts**, review the second consent and choose **Prepare drafts**. Check the cited draft and any answer the app could not support. Opening a listing or approving ranking does not share facts for drafting.
4. Stop at review. Nothing is entered on the employer’s form, sent by email or submitted. A new tab or reload drops the ranked application permission; if it expires or was used, rerank before granting a new draft approval.

See [ranking setup and limitations](./docs/RANKED_JOB_RECOMMENDATIONS.md) and [application handoff](./docs/RANKED_APPLICATION_EVIDENCE.md). Hosted Production does not enable ranking. Local checks use disposable data and fixture transports; they do not verify a hosted provider.

For outreach, **Pending reviews** also lists **Saved campaign plans** separately. These are planning notes, not approval to send or schedule. On a separately configured Preview, [Hunter contact research](./docs/HUNTER_CONTACT_DISCOVERY.md) shows provider-reported candidates and sources, not verified recipients or consent to contact them.

For the tool loop and authority boundaries, see [Career agent architecture](./docs/CAREER_AGENT_ARCHITECTURE.md).

