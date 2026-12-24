# Project plan

Karera combines three things in one chat: learning what job a person wants, writing to companies from evidence, and filling in application forms. The research question is whether well-chosen questions learn a person's preferences faster.

The state is from 24 December 2026. The proof for each target is in [the requirements](REQUIREMENTS_TRACEABILITY.md).

## Rules that do not change

- **A person approves** every email, campaign and application before it leaves.
- **A statement needs a source**: a page of the company or a fact the person approved.
- **Forms are filled in by fixed code**, not by a model that moves the mouse.
- **Unknown means stop.** At a CAPTCHA, a login or an unknown field the person takes over.
- **Measurements can be repeated.** Data, seeds, code and results are in the repository.

## Phases

| Phase | Content | State |
|---|---|---|
| 0 Early demo | Company, contact, draft, approval, test send | Done, except the send through real Gmail |
| 1 Design | Repository, diagrams, data model, Figma screens | Done. The Figma screens still need a last comparison with the app |
| 2 Data and first study | Job boards, job store, 50 invented people, simple baselines | Done |
| 3 Platform | Web app, database, sign-in, profile, chats, API description | Done |
| 4 Preference learning and agent | Preference service, questions, ranking, chat agent with approvals | Done |
| 5 Outreach | Research, evidence, drafts, Gmail, follow-ups, stopping | Built. Tested with a stand-in for Google |
| 6 Applications | Greenhouse and Lever forms, preview, approval, handing over | Built. Nothing submitted to a real employer |
| 7 Finish | Containers, health checks, faults, security, final measurements, guides | Partly done. See below |

## Still open

- A returned email through real Gmail. Sending, a reply and the stop of follow-ups were tried once with real Gmail.
- INTEGRATOR: first pictures (visual baselines) for the comparison of screens in CI.
- Running on a server. The containers are ready and tested in CI, but no server was chosen.
- People: check the job readings, the Q1 job labels, the 12 Q2 cases and the expected Q3 answers.
- Demo video, v1.0 tag and presentation.

## Not in version 1

Other application systems than Greenhouse and Lever, submitting without approval, emailing unchecked addresses, solving CAPTCHAs, training models, and other mail providers than Gmail.

## When an issue is done

The work is committed, the automatic checks pass, the documents are right, every action that leaves Karera has a test for approval and failure, and nothing secret or personal is in the repository.
