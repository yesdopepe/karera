# Karera

Karera is a conversational career agent that learns a job seeker's preferences, researches companies and contacts with traceable evidence, drafts evidence-grounded outreach, and supports controlled job-application workflows.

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

See [docs/](./docs/) for the proposal, diagrams, architecture decisions, delivery plan, and mockup workspace.

> Status: repository initialization in progress.
