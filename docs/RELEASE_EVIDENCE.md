# Karera classroom handover and evaluation

**Prototype, not v1.0.** Start with the [four-minute demo and offline fallback](CLASS_DEMO_RUNBOOK.md). Keep credentials, account identifiers, CVs and browser profiles out of the recording. Only show synthetic facts. The old public classroom route has been removed. The offline prototype and replays are not the signed-in app.

## Integrated checkpoint · 16 December 2026 (Istanbul)

| Evidence | Verified | Not verified by this check |
|---|---|---|
| [Integrated revision `27e386c`](https://github.com/yesdopepe/karera/commit/27e386c06b6178ca825acd730f1f7a52fedf88e0) | 321 web tests, including integration tests against disposable PostgreSQL, production-mode build, type checking, signed-in HTTP smoke, four Gmail preflight fixture tests, and 21 offline evidence checksums. | No production deployment, live Gmail grant, dispatch, employer submission, or hosted migration-ledger audit. |
| [Protected Preview at `27e386c`](https://karera-auth-staging-k6k4ou57h-phishbusts-projects.vercel.app/account/assistant) | Vercel reported the exact Preview deployment ready at 01:02. The build includes [#86](https://github.com/yesdopepe/karera/pull/86): a per-account limit of 12 Together admission attempts per 15-minute window, with job-search fallback. | No signed-in rehearsal on this deployment or live load test of the limit. The limit is not a project-wide spending cap. |
| [Earlier protected rehearsal at `bdd6e8a`](https://github.com/yesdopepe/karera/commit/bdd6e8a57c82003c40029302e9866e1bb615b618) | Signed in on the deployment-specific hostname with a synthetic account. Chat clarified a two-role request, kept the remote filter and showed Together interpretation on the selected-role turn; search returned no matches. | Signup failed on the stable branch hostname during this rehearsal. This is not a signed-in test of `27e386c`, a new provider benchmark, or a measure of credit consumption. |

Use the approved protected Preview for any further hosted verification. Keep production, live sending and application submission out of the classroom rehearsal.

**Newer code is not newer hosted evidence.** The source at [`9cf0c9e`](https://github.com/yesdopepe/karera/commit/9cf0c9ebbe084064e3051a212d87f70b66d2b767) includes [inline Greenhouse confirmation (#109)](https://github.com/yesdopepe/karera/pull/109) and [Docker browse-only evidence (#111)](https://github.com/yesdopepe/karera/pull/111). The [inline browser check](../evaluation/ui/README.md) uses a local fixture; the [Docker tests](https://github.com/yesdopepe/karera/blob/8d871f5/docs/outreach-source-research.md#browse-only-docker-research) use synthetic HTML. Neither is evidence that those changes were exercised in a signed-in protected Preview or that the product completed a Q2 case.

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

## Integrated classroom release gate

**Signed-in rehearsal, 14 December 2026:** On the [combined protected Preview](https://karera-auth-staging-igi5hlpsn-phishbusts-projects.vercel.app/account/assistant), a reused synthetic account signed in and later signed out. The two-role prompt offered both choices without attributing the first turn to Together. Selecting Data Engineer kept the remote filter and returned no matches rather than the unrelated database jobs. Together interpretation was accepted on the selected-role turn. Separately opened one known live Greenhouse form for private review without writing to the employer. Approved a campaign for one fixed synthetic recipient; reload retained the same receipt with zero emails sent and zero jobs scheduled. The fact-withdrawal rehearsal above is still evidence from #57, not this integrated check. If the live posting changes, use the clearly labeled offline replay.

The [integrated source snapshot](https://github.com/yesdopepe/karera/tree/7c0b4c5de645a8a74c5703f7440c2f193307bcba)
was deployed to the [combined protected Preview](https://karera-auth-staging-igi5hlpsn-phishbusts-projects.vercel.app/account/assistant) and includes [role choices that survive provider fallback](https://github.com/yesdopepe/karera/pull/67)
and the [Data Engineer title-filter regression](https://github.com/yesdopepe/karera/pull/68).
The combined local build passed 294 web tests against disposable PostgreSQL,
authenticated HTTP checks and a mobile-width browser run with upstream fixtures.
The [#68 CI](https://github.com/yesdopepe/karera/actions/runs/49374399002)
and [Compose smoke](https://github.com/yesdopepe/karera/actions/runs/49374399044)
are separate checks, not a hosted rehearsal.

On the earlier [#64 protected build](https://karera-auth-staging-cxysihz7b-phishbusts-projects.vercel.app/account/assistant),
the two-role prompt used local fallback. A subsequent Data Engineer message
showed an accepted Together interpretation and kept the remote filter; one live
Greenhouse application review opened without submission. Some returned titles
were too broad. This is why the integrated role-choice and search fixes need
their own rehearsal. Neither the provider badge nor the rehearsal measures
credit consumption. No live outreach delivery was tested.

## Local applicant confirmation

[#75](https://github.com/yesdopepe/karera/pull/75) separately passed [CI](https://github.com/yesdopepe/karera/actions/runs/49537986851) and [local stack smoke](https://github.com/yesdopepe/karera/actions/runs/49537987227). A signed-in 390 px browser run on a synthetic Greenhouse form verified confirmation, skipping, returning to a skipped question, and reset on reload for the supported sponsorship and primary programming language prompts. Temporary answers were not sent to an employer or saved to a profile. This is local with fixtures, not the protected Preview rehearsal above, general ATS support, or a Q3 score increase.

## Ten-minute presentation

Use the [Turkish rehearsal matrix](CLASS_REHEARSAL_MATRIX_TR.md) to record pass, fail, or not run for the exact classroom build before recording. Use the [Turkish recording script](CLASS_RECORDING_TR.md) for the full run. The [four-minute project-draft walkthrough](CLASS_DEMO_RUNBOOK.md) is a separate exercise from the applicant-confirmation and campaign checks.

## Evaluation readout

The following results come from **different experiments**. The #58 and #59 checks do not establish that either feature ran on the #57 Preview.

**Local performance smoke:** [The k6 run](../evaluation/load/README.md) passed 45/45 checks against the production build on a disposable local database. Overall HTTP p95 was 255.51 ms at 3 virtual users. This is not a hosted capacity or agent latency result.

| Question | Evidence | Limit |
|---|---|---|
| Q1: Which questions help ranking early? | [#58 crossed-seed replay](https://github.com/yesdopepe/karera/blob/0d33e8829896c85a39bc2e17d8ba85f2305ef879/evaluation/q1/README.md): 150 synthetic profiles, 22 partially labelled jobs, 3 profile seeds × 3 pair seeds. Fixed questions led deterministic information gain in all nine runs by learning-curve area (mean 0.8957 vs 0.8398). | Excluded 11,037 tied observations out of 27,000. The paired difference (information gain minus fixed) was −0.0559, conditional 95% bootstrap interval [−0.0633, −0.0483]. Not human feedback, an LLM comparison or the full four-policy study. |
| Q2: Are outreach claims supported? | [Offline pilot](https://github.com/yesdopepe/karera/blob/8d871f5/evaluation/outreach/pilot.integration.test.ts): two supported ikas claims and one blocked hiring claim. [#59 research approval](https://github.com/yesdopepe/karera/blob/ce94deac5280b7d0913c3155c5124c4c907f4058/apps/web/server/outreach/research-review.postgres.test.ts): synthetic source and recipient, approval with zero sends. | Fixture tests, not verified contacts, live delivery, reply handling or a completed 12-case evaluation. |
| Q1 supplement: Does the result depend on missing labels? | [#82 post-hoc shared-label replay](../evaluation/q1/README.md#does-the-policy-result-survive-the-shared-label-oracle): same 10,712 scored observations. Fixed questions vs deterministic information gain: 0.9075 vs 0.8341 under the original oracle; 0.9231 vs 0.8342 under the shared-label oracle. Shared-label difference (information gain minus fixed): −0.0889, conditional 95% interval [−0.0950, −0.0825]. | Repeated observations in a synthetic replay, not independent users, a live model comparison, or the proposed four-policy study. |
| Q2 supplement: Public-source annotations | [Candidate annotations](../evaluation/outreach/README.md): 12 annotation candidates prepared, including browse-only careers channels and negative controls. | Not an independently frozen set, with no complete matched app run, scored contact-retrieval rate, verified mailbox, or live dispatch. |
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

The script replays the earlier synthetic Q1 baseline and verifies the newer pinned public-label and label-bias reports. It checks Q2 fixture/source scoring and Q3 static forms and draft replay separately. The output records the checkout revision and whether the tracked working tree is clean, with a SHA-256 manifest for the exported files. Verify it from the output directory with `sha256sum -c SHA256SUMS`. The script requires pinned dependencies installed in advance and does not call a model, hosted database, employer form or email provider.

## Requirement status

| Requirement | Prototype capabilities across builds | Do not claim yet |
|---|---|---|
| R1 Candidate profile | Owner-approved CV facts and approved contact data | General résumé/application portability |
| R2 Chat agent | Saved conversation and resumable application preparation | Live dispatch with persisted approval and safe recovery |
| R3 Preference learning | Three-policy synthetic preference replays | Final Q1 or a gain over baselines in real use |
| R4 Job store | Public feed discovery | Complete ingestion/history and published Q1 gold corpus based on this evaluation |
| R5 Contact/channel | Source-linked pilot claims and fail-closed unsupported claims | General validated contact discovery |
| R6 Campaign | Approval-bound Gmail sending, follow-ups and reply/bounce cancellation, checked with [fault injection](../evaluation/campaign/README.md) against PostgreSQL and a local stand-in for Google | Delivery through real Gmail until a controlled test send is recorded |
| R7 Applications | Static discovery, exact approved-value preparation, and page-local applicant confirmation on supported Greenhouse prompts | Full browser automation, general prompt coverage or 85% accuracy |
| R8 Safety | Known local sign-in/ownership checks, review-only application and outreach paths | Completed production security assessment |

## Remaining proposal gates

Treat the [DOCX proposal](proposal/230291603_YamenKASHKASH.docx) as the source of
truth; an issue’s closed label is not acceptance evidence.

| Area | Next evidence needed |
|---|---|
| [#15 Classroom package](https://github.com/yesdopepe/karera/issues/15) | Use the [handover checklist](CLASS_REHEARSAL_MATRIX_TR.md#4-teslim-kontrolü) to package the final report, user guide, recorded demo and chosen build evidence. The local load and fault checks do not establish production behavior. |
| [#7 Q1](https://github.com/yesdopepe/karera/issues/7) | Freeze broader independent job labels and compare all four policies; report learning-curve area, round-10 pair accuracy against 0.75 and seed uncertainty. The merged paired-trace preflight checks comparability offline; it supplies no observed model run. |
| [#10 Q2](https://github.com/yesdopepe/karera/issues/10) and [#1](https://github.com/yesdopepe/karera/issues/1) | Independently review and freeze [all 12 candidate annotations](../evaluation/outreach/README.md#final-12-case-annotation-format-freeze-pending) before collecting and scoring matched application outputs. A local ikas capture rehearsal is not an observed run for this cohort. |
| [#11 Campaign](https://github.com/yesdopepe/karera/issues/11) | Record one controlled send, reply and bounce through a real Gmail test account. |
| [#12 ATS](https://github.com/yesdopepe/karera/issues/12) | Closed in GitHub with no closure comment, but the frozen replay is below 85% and no live form entry, controlled submission or dynamic validation was demonstrated. [#65](https://github.com/yesdopepe/karera/pull/65) adds an isolated expected-year suggestion with new writes disabled by default; it does not close the proposal gate. |
| [#9 Agent](https://github.com/yesdopepe/karera/issues/9), [#13 security](https://github.com/yesdopepe/karera/issues/13), [#16 hosted parity](https://github.com/yesdopepe/karera/issues/16) | Keep review-only behavior, document outstanding dispatch approval gates, and verify authorized runtime configuration and migration provenance before claiming production readiness. |
| [#5 Design](https://github.com/yesdopepe/karera/issues/5) | Use the [offline prototype](mockups/prototype.html) for the class walkthrough; do not present it as the proposal’s native Figma deliverable. |

Keep #15 open. Do not tag v1.0 based on this prototype package.
