# Karera project plan

## 1. Product thesis

Karera is a conversational career agent that unifies three workflows:

1. preference learning and job shortlisting;
2. evidence-grounded company/contact research plus cold-email campaigns;
3. controlled Greenhouse/Lever application automation.

The research contribution is the active preference-learning loop: an LLM proposes structured candidate questions and a Bayesian preference model selects the next question using expected information gain (EIG).

## 2. Non-negotiable product principles

- **Human approval before side effects.** Sending email, launching a campaign, or submitting an application must stop for explicit approval.
- **Evidence before claims.** Company-specific outreach claims must be tied to official company evidence or user-approved portfolio/CV evidence.
- **Deterministic automation where possible.** Greenhouse/Lever form interaction should be adapter-driven, not free-form browser behavior.
- **Unknown means stop.** CAPTCHA, login, unrecognized fields, unsafe URLs, or low-confidence contact data must hand control back to the user.
- **Reproducibility.** The preference-learning benchmark, seeds, job pool, synthetic profiles, evaluation scripts, and outputs must be versioned.

## 3. System boundaries for v1.0

### Included
- Next.js web application
- tRPC API
- PostgreSQL + pgvector + Drizzle
- Better Auth
- LangGraph.js agent orchestration
- FastAPI preference-learning service
- pg-boss background jobs
- Gmail API as the reference mail provider
- Greenhouse and Lever job ingestion
- Greenhouse and Lever Playwright application adapters
- Docker Compose
- Vitest + integration tests + k6

### Explicitly out of scope for v1.0
- Arbitrary ATS support
- Unattended application submission
- Sending to unverified addresses
- Automatic CAPTCHA bypass
- Training foundation models
- A general-purpose CRM
- Full multi-provider email support beyond a provider interface + Gmail reference implementation

## 4. Delivery sequence

### Phase 0 — Immediate validation
Goal: prove the most commercially legible workflow before building everything.

Demo slice:
1. user enters a target company/role;
2. system gathers official company evidence;
3. system proposes a relevant contact/channel with source/confidence;
4. system drafts an evidence-grounded email;
5. user approves/edits;
6. controlled test send through Gmail.

### Phase 1 — Repository + design contract
Deliverables:
- repository structure;
- requirement traceability;
- use-case, architecture, workflow, AI-pipeline, and data-model diagrams;
- issue backlog;
- Figma workspace with at least six clickable screens;
- ER schema + data dictionary;
- API/integration contracts.

### Phase 2 — Data + research baseline
Deliverables:
- versioned real-job corpus;
- Greenhouse/Lever ingestion;
- normalized job schema;
- 50 synthetic preference profiles;
- CV/static-form baselines;
- first Q1 benchmark run.

### Phase 3 — Platform foundation
Deliverables:
- Next.js + tRPC application;
- Postgres/pgvector + migrations;
- Better Auth;
- candidate profile;
- persistent conversations/workflows;
- OpenAPI/Swagger surface where applicable.

### Phase 4 — AI integration
Deliverables:
- FastAPI preference service;
- structured query candidates;
- Bayesian preference update;
- EIG query selection;
- shortlist recomputation;
- LangGraph agent with approval interrupts.

### Phase 5 — Outreach workflow
Deliverables:
- company/contact research;
- evidence store;
- supported-claim checker;
- email draft;
- Gmail sending;
- configurable follow-ups;
- reply/bounce cancellation;
- duplicate-first-send protection.

### Phase 6 — Application workflow
Deliverables:
- Greenhouse adapter;
- Lever adapter;
- deterministic field mapping;
- preview/approval;
- dry-run fixtures;
- unknown-field/CAPTCHA/login handoff.

### Phase 7 — Hardening + delivery
Deliverables:
- Docker deployment;
- health checks;
- masked logs;
- retries;
- backup/restore validation;
- k6;
- fault injection;
- prompt-injection + SSRF checks;
- final benchmark;
- user guide;
- demo video;
- v1.0 tag.

## 5. Measurable success gates

### Q1 — preference learning
- 50 synthetic profiles;
- compare: static/CV baseline, fixed form, LLM-selected questions, structured LLM + EIG;
- report pairwise accuracy for rounds 1-10;
- report learning-curve area;
- proposed method beats at least one strong baseline;
- round-10 mean pairwise accuracy >= 0.75;
- repeated seeds with 95% confidence intervals.

### Q2 — research + outreach
- 12 company-role cases;
- >= 90% of verifiable email claims supported by evidence;
- suitable contact/channel appears among early recommendations in >= 10 cases;
- zero duplicate first sends.

### Q3 — application automation
- >= 15 dry-run forms across Greenhouse/Lever;
- required-field accuracy >= 85%;
- pending follow-up cancellation < 5 minutes after reply/bounce;
- zero automatic submissions on unknown fields.

## 6. Critical path

1. Repository + diagrams + issues
2. Immediate outreach demo
3. Data schema and evidence model
4. Job ingestion + benchmark dataset
5. Preference-learning baseline
6. Agent persistence + approval model
7. Gmail campaign workflow
8. Greenhouse/Lever application workflow
9. Deployment/security/testing
10. final evaluation and report

## 7. Parallelizable workstreams

Once the repository foundation is stable, these can proceed independently:

- **A — Web/platform:** Next.js, tRPC, auth, persistence
- **B — Preference research:** synthetic profiles, Bayesian model, EIG, benchmark
- **C — Data/research:** Greenhouse/Lever ingestion, company evidence, contact discovery
- **D — Automation:** Gmail/pg-boss and ATS adapters
- **E — UX:** Figma, user flows, approval/error states
- **F — Quality:** fixtures, tests, k6, security checks

Integration checkpoints happen at the end of each weekly milestone so parallel work does not drift.

## 8. Definition of done for every issue

An issue is done only when:
- acceptance criteria are checked;
- code or artifact is committed;
- automated checks pass where applicable;
- docs/traceability is updated if architecture or requirements changed;
- side-effecting workflows have an approval/error-path test;
- no secrets or personal data are committed.
