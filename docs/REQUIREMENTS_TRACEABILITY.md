# Requirements traceability

| Requirement | Meaning | Primary implementation | Verification |
|---|---|---|---|
| R1 Candidate profile | CV-derived skills saved only with approval; hard constraints/consent; deletion; tenant isolation | profile, auth, persistence | authorization tests + deletion test |
| R2 Chat agent | tool/source/error visibility; persistent state; approval before side effects | LangGraph + workflow store | interrupt/resume tests |
| R3 Preference learning | structured preference dimensions; shortlist updates; EIG stop suggestion; explanations | FastAPI preference service | Q1 benchmark |
| R4 Job store | source/id/fetch time/fingerprint; idempotent ingestion; versioning; dedupe | Greenhouse/Lever ingestion + DB | ingestion fixtures + idempotency tests |
| R5 Contact/channel | source, confidence, verification; no sending to unverified address | contact/evidence model | Q2 gold cases |
| R6 Email/campaign | single/campaign approval; daily limit; configurable follow-ups; reply/bounce cancellation; duplicate-send prevention | Gmail + pg-boss | campaign state tests + fault injection |
| R7 Applications | Greenhouse/Lever [form preparation and approved submit](APPLICATIONS.md); required-field checks; preview approval; handoff for CAPTCHA/login/unknown | Playwright adapters | Q3 dry-run forms |
| R8 Security/logging | external text is untrusted; internal-network targets blocked; tokens/secrets protected; sensitive log masking | tool gateway + config + logging | prompt-injection/SSRF/secret tests |

## Cross-cutting acceptance gates

- Every side effect has an explicit approval state.
- Every external source record has provenance and fetch timestamp.
- Every workflow is resumable after process restart.
- Every queue job is idempotent or carries a deduplication key.
- Unknown/unsafe states fail closed.
