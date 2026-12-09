# Karera classroom handover and evaluation

**Scope: prototype, not v1.0.** The protected preview and the public fixture are different builds. The public walkthrough uses browser fixtures; only the protected preview can exercise real Karera sign-in and server state. Use a disposable account with synthetic applicant facts. Do not upload a real CV or enable email delivery during the presentation.

## User guide and demo checklist

1. Start with the [classroom and staging runbook](CLASS_DEMO_RUNBOOK.md). Open the authenticated assistant workspace in the protected preview; if it is unavailable, use the local signed-in rehearsal or label the public walkthrough as simulated.
2. In the workspace, start and save an application task. Continue the chat, reload at the follow-up question, and resume the same saved task. The [conversation runbook](CONVERSATIONAL_DEMO_RUNBOOK.md) gives the supported prompts.
3. Select a published posting. Open the application preview. Explain the evidence next to each proposed value, the manual field list and the difference between unverified and optional. Show only a prepared preview; do not enter data on an employer page.
4. Open the [outreach dry run](OUTREACH_CAMPAIGN_DRY_RUN.md). Show sourced company statements and approval. Approve the same dry run twice: the receipt ID remains the same and the email/job counts stay zero.
5. Record the app and evidence panels only. Verify that the recording contains no login credentials, CV, tokens, email, or browser-account details. Use a backup recording or local fixture if hosted sign-in fails; identify the fallback on the slide.

### 10–15 minute presentation

| Time | What to show |
|---|---|
| 0–2 min | Job-search problem, requirements and one system diagram |
| 2–5 min | Signed-in chat, saved task and restart recovery |
| 5–8 min | Prepared application answers and safe manual handoff |
| 8–10 min | Evidence-based outreach review and repeat-approval dry run |
| 10–12 min | Evaluation table, limits and next release gates |

## Evaluation readout

| Question | Verified evidence | Still missing |
|---|---|---|
| Q1 preference learning | Key-free simulator: 50 synthetic profiles, 36 synthetic jobs, three deterministic policies and rounds 1–10. Seed 401 AUC: static .500, fixed .816, information gain .811. | Independently labeled real-job pool for the full experiment, fourth model policy, final multi-seed comparison and intervals. |
| Q2 grounded outreach | Two independently reviewed ikas company/role claim cases plus an unsupported-claim control. Repeated approval produced one dry-run receipt, zero sends and zero scheduled jobs. | Independently labeled 12-case contact/claim table and controlled dispatch results. |
| Q3 application fields | Offline replay of 15 captured forms: 130/130 initially confirmed required groups detected; 55/130 exact approved values prepared (42.31%); 75 remained manual. Greenhouse 30/76, Lever 25/54. | 85% target, dynamic requiredness, actual employer-site autofill, controlled submission and measured follow-up cancellation. |

The six unverified Lever conditionals are outside the initial required-field denominator. Results are scoped to the captured forms, not all controls or employers. The scorer's wrong-value mutation counts an intentionally wrong prepared value as unsafe; it is a scorer regression test, not a reported defect in the recorded adapter suggestions.

Run `pnpm install --frozen-lockfile`, then `bash evaluation/release/reproduce.sh /tmp/karera-review-01` with a new output directory, Node 22+ and Python 3.13. This produces three **synthetic** seed reports, offline Q2 test logs, and the fixed Q3 replay report. The checkout revision is distinct from the adapter revision embedded in the captured replay. No external services are required by these checks after dependency installation.

## Requirement status

| Requirement | Demonstrated | Do not claim yet |
|---|---|---|
| R1 Candidate profile | Owner-approved CV facts and approved contact data | General résumé/application portability |
| R2 Chat agent | Saved conversation and resumable application preparation | Live dispatch with persisted approval and safe recovery |
| R3 Preference learning | Synthetic three-policy rehearsal | Final Q1 or a gain over baselines in real use |
| R4 Job store | Public feed discovery | Complete ingestion/history and published Q1 gold corpus based on this evaluation |
| R5 Contact/channel | Source-linked pilot claims and fail-closed unsupported claims | General validated contact discovery |
| R6 Campaign | Idempotent dry-run receipt | Delivery, retry safety and reply/bounce cancellation |
| R7 Applications | Static discovery and exact approved-value preparation | Full browser automation or 85% accuracy |
| R8 Safety | Known local sign-in/ownership checks, review-only application and outreach paths | Completed production security assessment |

Do not tag v1.0 based on this package. Track unfinished release gates in [#15](https://github.com/yesdopepe/karera/issues/15): full Q1/Q2 evaluation; campaign fault injection and load results; security review; and a signed-in hosted rehearsal. Preserve test scope and negative results in the final report.
