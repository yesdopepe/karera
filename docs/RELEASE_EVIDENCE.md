# Karera classroom handover and evaluation

**Prototype, not v1.0.** Start with the [four-minute demo and offline fallback](CLASS_DEMO_RUNBOOK.md). Keep credentials, account identifiers, CVs and browser profiles out of the recording. Only show synthetic facts. The public classroom UI is a separate simulation.

## Hosted rehearsal · 14 December 2026

[Protected Preview](https://karera-auth-staging-g6ekxzcnm-phishbusts-projects.vercel.app/account/assistant) · [#57 revision 55d6b02](https://github.com/yesdopepe/karera/commit/55d6b0219291d9df9f41d81e93a3edcede64e7db)

| Check | Observed on this build |
|---|---|
| Authentication | Registered a synthetic account, signed out, logged in separately with a password and signed out again. Signed-out access redirected to sign-in. |
| Live form read | `Prepare application for Greenhouse job 8935315002` found GitLab's Backend Engineer, Trusted Agentic Development posting: 22 question groups, 12 required. |
| Before approval | No project draft. The AI-assisted code review and testing question stayed blank. |
| After approval | Chat reported one draft without revealing the approved sentence. The review displayed that sentence. Still 0 auto-filled and 12 required questions needing attention. |
| After removing the fact | A fresh review left the same answer blank again. |

No employer submission or Gmail send took place. This was not an audit of the hosted migration ledger, an external model benchmark or a test of saved-task recovery. A live posting may change. Repeat the checks on the final integrated build before claiming release readiness.

## Ten-minute presentation

| Time | Show |
|---|---|
| 0–1 min | Why an unsupported answer is worse than a blank one. |
| 1–5 min | The signed-in before/after/removal sequence above, or the clearly labelled offline replay. |
| 5–7 min | The [campaign simulation](CONVERSATIONAL_DEMO_RUNBOOK.md) if rehearsed on your build. Otherwise show the [offline approval test](../evaluation/outreach/pilot.integration.test.ts): a retry reuses one receipt, with zero sends and zero scheduled jobs. |
| 7–10 min | The evaluation below. Explain why a useful draft is not a completed required answer. |

## Evaluation readout

The following results come from **different experiments**. The #58 and #59 checks do not establish that either feature ran on the #57 Preview.

**Local performance smoke:** [The k6 run](../evaluation/load/README.md) passed 45/45 checks against the production build on a disposable local database. Overall HTTP p95 was 255.51 ms at 3 virtual users. This is not a hosted capacity or agent latency result.

| Question | Evidence | Limit |
|---|---|---|
| Q1: Which questions help ranking early? | [#58 crossed-seed replay](https://github.com/yesdopepe/karera/blob/0d33e8829896c85a39bc2e17d8ba85f2305ef879/evaluation/q1/README.md): 150 synthetic profiles, 22 partially labelled jobs, 3 profile seeds × 3 pair seeds. Fixed questions led deterministic information gain in all nine runs by learning-curve area (mean 0.8957 vs 0.8398). | Excluded 11,037 tied observations out of 27,000. The paired difference (information gain minus fixed) was −0.0559, conditional 95% bootstrap interval [−0.0633, −0.0483]. Not human feedback, an LLM comparison or the full four-policy study. |
| Q2: Are outreach claims supported? | [Offline pilot](../evaluation/outreach/pilot.integration.test.ts): two supported ikas claims and one blocked hiring claim. [#59 research approval](https://github.com/yesdopepe/karera/blob/ce94deac5280b7d0913c3155c5124c4c907f4058/apps/web/server/outreach/research-review.postgres.test.ts): synthetic source and recipient, approval with zero sends. | Fixture tests, not verified contacts, live delivery, reply handling or a completed 12-case evaluation. |
| Q3: How many required answers were ready? | [Historical static replay](../evaluation/q3/REAL_FORMS.md): 15 forms, 130/130 initially confirmed required groups detected. **55/130** exact approved values prepared (42.31%): Greenhouse 30/76, Lever 25/54. 75 remained manual. | Six unverified Lever conditionals excluded. Below the 85% target. No dynamic validation, employer-site fills or submissions. |
| Q3 supplement: Did project drafts stay separate? | [#57 offline replay](../evaluation/q3/draft-replay.test.ts): 123 Greenhouse core groups × 8 synthetic profiles = 984 checks. Three expected drafts, including one missing an outcome. No drafts in 728 checks on six control postings. | Zero extra ready answers. Do not add these drafts to 55 or use 984 as the required-field denominator. |

## Reproduce the offline evidence

From the repository root with Node 22, pnpm 10.22.0 and Python 3.13, run:

```sh
pnpm install --frozen-lockfile
out=$(mktemp -d)
bash evaluation/release/reproduce.sh "$out/results"
cat "$out/results/SCOPE.txt" "$out/results/checkout-revision.txt"
```

On #57 this runs the **earlier synthetic Q1 baseline** (50 profiles, 36 synthetic jobs and three pair seeds), Q2 pilot tests and the fixed Q3 replay. The recorded adapter revision is distinct from the checkout revision. Run the [two fallback commands](CLASS_DEMO_RUNBOOK.md) for the draft supplement. The #58 result requires its [pinned code and report](https://github.com/yesdopepe/karera/tree/0d33e8829896c85a39bc2e17d8ba85f2305ef879/evaluation/q1) and `python3 evaluation/q1/multiseed.py --check`. The [#59 database test](https://github.com/yesdopepe/karera/blob/ce94deac5280b7d0913c3155c5124c4c907f4058/docs/outreach-source-research.md) requires disposable local PostgreSQL, not the hosted Preview.

## Requirement status

| Requirement | Prototype capabilities across builds | Do not claim yet |
|---|---|---|
| R1 Candidate profile | Owner-approved CV facts and approved contact data | General résumé/application portability |
| R2 Chat agent | Saved conversation and resumable application preparation | Live dispatch with persisted approval and safe recovery |
| R3 Preference learning | Three-policy synthetic preference replays | Final Q1 or a gain over baselines in real use |
| R4 Job store | Public feed discovery | Complete ingestion/history and published Q1 gold corpus based on this evaluation |
| R5 Contact/channel | Source-linked pilot claims and fail-closed unsupported claims | General validated contact discovery |
| R6 Campaign | Idempotent dry-run receipt | Delivery, retry safety and reply/bounce cancellation |
| R7 Applications | Static discovery and exact approved-value preparation | Full browser automation or 85% accuracy |
| R8 Safety | Known local sign-in/ownership checks, review-only application and outreach paths | Completed production security assessment |

Keep [#15](https://github.com/yesdopepe/karera/issues/15) open for the final integrated rehearsal, full Q1/Q2 evaluation, campaign fault injection and load results, and security review. Do not tag v1.0 based on this package.
