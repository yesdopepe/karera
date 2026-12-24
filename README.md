# Karera

Karera is a career assistant you talk to. It finds jobs that fit you, fills in application forms and writes emails to companies from facts it can show you. **Nothing is sent until you approve it.**

It is a university course project. The original [proposal](docs/proposal/230291603_YamenKASHKASH.docx) is in Turkish.

## Start it

You need [Node](https://nodejs.org) 22.14 or newer and pnpm 10.22 (`npm install -g pnpm@10.22.0`). [Python](https://www.python.org/downloads/) 3.11 or newer is needed only for the preference questions. It works the same on Windows, macOS and Linux, without Docker.

```sh
pnpm install
pnpm start:all
```

The first start builds the web app, which takes a few minutes. When the terminal says `Ready`, open <http://localhost:3000> and create an account. Press Ctrl+C once to stop. Ports 3000, 3101, 5432 and 8000 must be free; [Running Karera](docs/DEPLOYMENT_AND_OPERATIONS.md) says how to use others.

`pnpm dev:all` starts the same with a development server, for changing code.

Both commands start their own PostgreSQL, apply the migrations and run the web app, the worker and the preference service. Data stays in `.karera-db` in this folder. The worker then reads public job boards, so the first jobs appear after some minutes.

## Settings

Karera starts without any settings. Each one below turns on a part of it. Copy [`.env.example`](.env.example) to `apps/web/.env`, empty `DATABASE_URL` in the copy so that Karera keeps using its own database, fill in what you have and restart. Never commit this file.

| Setting | Without it |
|---|---|
| `KARERA_ASSISTANT_TOGETHER_API_KEY` | The chat says that the assistant is not set up. Job facts, company research and drafts are not made. Pages and buttons still work. |
| `KARERA_BROWSER_CHANNEL=chrome` | Uses Playwright's Chromium for application forms. Install it once: `pnpm --filter @karera/web exec playwright install chromium` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No Google sign-in and no Gmail, so no email can be sent. See [Campaigns and Gmail](docs/CAMPAIGNS.md). |
| `KARERA_HUNTER_API_KEY` | Karera cannot look up people or check addresses, and an unchecked address cannot get email. |
| `KARERA_DELIVERY_MODE`, `DEMO_ALLOWED_RECIPIENTS` | Email goes only to the addresses you list. This is the safe default. |

## How it works

```mermaid
flowchart LR
  P[Person] <--> W[Web app<br/>Next.js, tRPC, chat agent]
  W <--> D[(PostgreSQL<br/>data, chat state, job queue)]
  W <--> S[Preference service<br/>FastAPI]
  W --> L[Language model<br/>Together AI]
  D <--> K[Worker<br/>pg-boss]
  K --> L
  K --> J[Job boards and company pages]
  K -->|after approval| G[Gmail]
  K -->|after approval| F[Greenhouse and Lever forms]
```

The chat agent can read, prepare and suggest. It has no tool that approves, sends or submits. Only a button on the page that shows the exact content does that, and the worker checks the approval again just before it acts. More in [the assistant](docs/ASSISTANT.md) and [the diagrams](docs/diagrams/README.md).

| Folder | Content |
|---|---|
| `apps/web` | Web app, API, worker and browser tests |
| `services/preference-service` | Python service that learns job preferences |
| `packages/contracts` | Shared input and output shapes |
| `evaluation` | Measurements and their results |
| `infra` | Container images and Docker Compose |
| `docs` | [Guides, report and decisions](docs/README.md) |

## Check it

| Command | What it checks |
|---|---|
| `pnpm lint` | Code rules |
| `pnpm typecheck` | Types |
| `pnpm test` | Unit tests. Tests that need a database are skipped. |
| `pnpm test:evaluation` | The evaluation tools |
| `pnpm docs:check` | Every relative link in the documents |
| `pnpm e2e` | The real product in a browser, on its own new database. It does not read `.env` and needs Playwright's Chromium: `pnpm --filter @karera/web exec playwright install chromium` |
| `python -m pytest` in `services/preference-service` | The preference service. First run `python -m pip install -e ".[dev]"` there. |

GitHub runs all of these for every pull request, together with the database tests and Docker Compose. [Running Karera](docs/DEPLOYMENT_AND_OPERATIONS.md) has the database tests, Compose, backups and servers.

## What is not shown

- **No application was submitted to a real employer.** All 20 recorded real forms have a CAPTCHA. Karera never solves one, so in practice the person finishes such a form.
- **The preference method is not clearly better than a good fixed list of questions.** The difference is 0.004, with invented people.
- **People have not checked the quality results.** Most labels were made by language models.
- **Email was tested against a stand-in for Google.** See [the release evidence](docs/RELEASE_EVIDENCE.md) for what is still open.

Every target of the proposal, with its proof and status, is in [the requirements](docs/REQUIREMENTS_TRACEABILITY.md).
