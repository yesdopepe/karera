# Requirements

What the [proposal](proposal/230291603_YamenKASHKASH.docx) asked for, what was built, the proof, and what is missing. The proposal text decides when a document and the proposal differ.

| Status | Meaning |
|---|---|
| **Met** | Built, and an automatic test or a measurement shows it |
| **Partly met** | A named part is missing or was not reached |
| **Not met** | The target was measured and missed, or never tried |
| **Needs a person** | Only a person can decide it, and nobody has yet |

## Summary

| Target | Status |
|---|---|
| R1 Candidate profile | Met |
| R2 Chat agent | Met |
| R3 Preference learning | Met |
| R4 Job store | Partly met: few job readings were checked by a person |
| R5 Contacts and channels | Partly met: live contact lookup was not measured |
| R6 Email and campaigns | Partly met: a returned email was not tried with real Gmail |
| R7 Applications | Partly met: nothing was submitted to a real employer |
| R8 Security and logs | Met |
| Q1 Preference learning | Targets met, with a very small lead |
| Q2 Research and email | Needs a person |
| Q3 Applications | Partly met: over the target by one count, under it by another |

## Functions

### R1 Candidate profile: met

- **Target.** Skills from a CV are saved only after approval. Hard limits and consent are kept. A person can delete everything and never sees another person's data.
- **Built.** [CV and details](../apps/web/app/account/application-preview/profile), [first steps](../apps/web/app/account/onboarding), [download and deletion](../apps/web/server/account).
- **Proof.** [A second person calls every API procedure](../apps/web/server/security/access.postgres.test.ts) and gets nothing. [Deletion covers every table that points at a person](../apps/web/server/account/account-data.postgres.test.ts). [Facts from a CV are a proposal with a quote, not a saved fact](../apps/web/server/cv/extract.test.ts).

### R2 Chat agent: met

- **Target.** The person sees tools, sources and errors. State survives. Side effects wait for approval.
- **Built.** [Chat agent](../apps/web/server/chat) with LangGraph checkpoints. See [the assistant](ASSISTANT.md).
- **Proof.** [Chat tests](../apps/web/server/chat/chat.postgres.test.ts): a typed "yes" approves nothing, a click continues once in two tabs, and a restart does not repeat a finished step. [84 of 84 automatic checks with the real model](../evaluation/agent/README.md).
- **Limit.** Reading the same replies found a wrong or misleading sentence in 6 of 79. The reader was the coding agent, not a person.

### R3 Preference learning: met

- **Target.** Structured preferences, a list that changes after each answer, a hint when more questions help little, and reasons.
- **Built.** [Preference service](../services/preference-service/README.md), [ranking](../apps/web/server/jobs), [questions](../apps/web/server/preferences).
- **Proof.** [Preference tests](../apps/web/server/preferences/preferences.postgres.test.ts): the order moves after an answer and gives the reason, answers can be changed or removed, and Karera suggests stopping. How good the method is belongs to Q1.

### R4 Job store: partly met

- **Target.** Source, id, fetch time and fingerprint for each posting. Reading twice adds nothing. Changes keep versions. 20 to 30 postings checked by hand.
- **Built.** [Job store](../apps/web/server/jobs), [how it works](JOB_INGESTION.md).
- **Proof.** [Job store tests](../apps/web/server/jobs/store.postgres.test.ts). [148 of 150 facts correct in 25 postings](../evaluation/extraction/README.md).
- **Missing.** The labels for those 25 postings were written by the coding agent. **A person still has to check them.** The numbers are from the second run: in the first, an output limit cut off 10 of 25 readings.

### R5 Contacts and channels: partly met

- **Target.** Source, confidence and check result for each contact, a reason for the choice, and no email to an address that was not checked.
- **Built.** [Company research](../apps/web/server/research), [how it works](OUTREACH_RESEARCH.md).
- **Proof.** [Contact rules](../apps/web/server/research/contacts.test.ts), [the latest check is read again before sending](../apps/web/server/campaigns/campaign.postgres.test.ts).
- **Missing.** How often the suggested person is the right one was not measured. See Q2.

### R6 Email and campaigns: partly met

- **Target.** One approval for an email or a campaign, a daily limit, follow-ups the person chooses, a stop after a reply or a returned email, and never a second first email.
- **Built.** [Campaigns](../apps/web/server/campaigns), [how it works](CAMPAIGNS.md).
- **Proof.** [20 of 20 fault cases](../evaluation/campaign/README.md) with real worker processes and a local stand-in for Google. [Campaign tests](../apps/web/server/campaigns/campaign.postgres.test.ts).
- **Real Gmail.** [One controlled test](RELEASE_EVIDENCE.md#still-open) between two inboxes of the project owner: sent, delivered, answered, and the follow-up cancelled 18 seconds after the reply.
- **Missing.** A returned email through real Gmail. The Google project is in test mode, so a connection lasts seven days and only listed test users can connect.

### R7 Applications: partly met

- **Target.** Practice runs and controlled submission on Greenhouse and Lever, a check of required fields, a preview to approve, and handing over at a CAPTCHA, a login or an unknown field.
- **Built.** [Applications](../apps/web/server/applications), [how it works](APPLICATIONS.md).
- **Proof.** [Browser tests on local forms](../apps/web/server/applications/browser/visit.test.ts): one submission after approval, and a stop at a CAPTCHA, a login or a changed form. [Tests of the whole path](../apps/web/server/applications/applications.postgres.test.ts).
- **Missing.** **Nothing was submitted to a real employer**, only to a local test form. All 20 recorded real forms have a CAPTCHA, so a person must finish those.

### R8 Security and logs: met

- **Target.** Outside text is never an instruction, internal addresses are blocked, keys are protected, logs hide personal data, and all of this is tested.
- **Built and proof.** [The security checklist](SECURITY_CHECKLIST.md) names the test for each rule.
- **Limit.** These are the project's own tests. Nobody outside the project has tested the security.

## Questions

### Q1 Do well-chosen questions learn preferences faster? Targets met, with a very small lead

| Target | Result | |
|---|---|---|
| 50 invented people | 250 (5 seeds with 50 each) | Met |
| Larger area under the learning curve than at least one strong baseline, rounds 1 to 10 | 0.887, against 0.884 for the fixed form. Difference 0.004 (95% interval 0.002 to 0.005) | Met, barely |
| Pair accuracy of at least 0.75 after 10 questions | 0.978 (0.974 to 0.980) | Met |

Files: [results](../evaluation/q1/benchmark/results/results.json), [table](../evaluation/q1/benchmark/results/summary.csv), [protocol written before scoring](../evaluation/q1/benchmark/PROTOCOL.md).

What these numbers do not show:

- **The language model adds nothing.** The same rule with a ready-made list of questions reaches 0.889. The model's questions are 0.002 lower.
- **The rule exactly as the proposal words it loses to the fixed form**: 0.866 against 0.884. The rule that wins chooses for the expected gain in pair accuracy instead of information in bits. It was picked on separate development data, before the protocol was fixed.
- For 108 of 250 people the proposed method did worse than the fixed form.
- The proposal wanted multilingual E5 in the CV baseline. That baseline reads the CV facts directly, **without E5**.
- The people are invented, and two models labelled the postings. No person checked the labels.
- The study has its own learner. **It does not measure the preference service inside the product**, which chooses by bits. That service was only [simulated with 30 invented people](../services/preference-service/README.md).

### Q2 Is what the emails say true, and do they go to the right place? Needs a person

| Target | Result | |
|---|---|---|
| 12 company and role cases | 12 read, 12 drafts | Met |
| At least 90% of checkable statements supported | A second model supports 147 of 156 facts (94.2%) and 21 of 21 draft sentences. **A person checked 0** | Needs a person |
| A suitable person or channel among the first suggestions in at least 10 cases | The labelled careers page was in the first three in **6 of 10** labelled cases. People were not judged | Not met by this count, needs a person |
| No second first email | 46 people, at most one each | Met, with a stand-in for Google |

Files: [results](../evaluation/outreach/product/results.json), [what to review](../evaluation/outreach/product/README.md), [campaign results](../evaluation/campaign/results.json). Two defects were fixed after this run, and it was not repeated.

### Q3 Are forms filled in correctly, and do follow-ups stop? Partly met

| Target | Result | |
|---|---|---|
| At least 15 forms | 20 recorded real forms, 10 Greenhouse and 10 Lever | Met |
| At least 85% of required fields correct | First run: 193 of 215 handled correctly (89.8%). Leaving a question for the person counts as correct when only they can answer it | Met by this count |
| The same, counting only fields that Karera could answer | First run: 99 of 121 filled (**81.8%**) | **Not met** |
| Follow-ups cancelled within 5 minutes of a reply | 10 replies: median 33 seconds, longest 59 | Met, with a stand-in for Google |
| No submission with unknown fields | 19 incomplete forms, 0 passed the check, 0 submitted | Met |

Files: [first run](../evaluation/q3/product/results.json), [after fixes](../evaluation/q3/product/results-after-fixes.json), [method](../evaluation/q3/product/README.md), [campaign results](../evaluation/campaign/results.json).

After two fixes the same forms gave 209 of 215 (97.2%) and 115 of 121 (95.0%). The fixes were learned from these forms, so **this is not an independent result**. New forms would be needed. A model wrote the expected answers, and no person checked them.

## Other work the proposal lists

| Item | Status |
|---|---|
| Figma prototype with at least 6 screens | [Figma file](https://www.figma.com/design/IanYjkdj0aMff1oNMPypCT), page "Karera v1 · Final product" |
| Data model, data dictionary, diagrams | [Data dictionary](data-dictionary.md), [diagrams](diagrams/README.md) |
| Fault tests | Met, see R6 |
| Load test | 8 people at the same time, 5,000 jobs, 488 requests, none failed. 95% of the requests were faster than: job search 260 ms, Jobs page 291 ms, Campaigns page 129 ms, preference answer 302 ms. All seven routes stayed inside [their limits](../evaluation/load/product-budget.json). Windows computer with 16 threads, 2026-12-24, [full result](../evaluation/load/product-results.json). |
| Pictures of every screen compared in CI | Met: [accepted pictures](../apps/web/e2e/visual/baselines) of 37 screens, on phone and desktop, light and dark. The workflow [Screens](../.github/workflows/visual.yml) compares them on every change |
| Running on a server | Not done. The app runs on one computer with `pnpm start:all`, and in containers in CI. |
| Privacy: business addresses only, deleted after 90 days | Met: [contact rules](../apps/web/server/research/contacts.test.ts), [nightly deletion](../apps/web/server/account/purge.postgres.test.ts) |
| Privacy: a model provider that does not train on the data, legal advice | Needs a person: the project owner has to check Together AI's terms and ask an adviser |
| User guide, report | [English](USER_GUIDE.md), [Turkish](USER_GUIDE_TR.md), [report](CLASS_REPORT_TR.md) |
| v1.0 | [Release](https://github.com/yesdopepe/karera/releases/tag/v1.0.0) |
| Demo video, presentation | Made, not in the repository. [Demo script](DEMO.md) |
