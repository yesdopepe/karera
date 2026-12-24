# Job applications

Karera fills in a real Greenhouse or Lever form, shows it to the person, and submits it once after they approve. Pages: `/account/applications`, `/account/applications/[id]` and `/account/applications/saved-answers`.

## Steps

1. **Start.** The person gives the link of one job on `job-boards.greenhouse.io`, `boards.greenhouse.io`, `jobs.lever.co` or `jobs.eu.lever.co`. Any board works. Karera reads the public job API and creates the job row if it is new.
2. **Prepare** (`application.prepare` in the worker). A browser opens the form, reads its fields, fills approved answers and attaches the saved CV. Every request that could change something is blocked, and a chosen file is kept on this machine. Karera takes a picture and stops.
3. **Review.** The page shows every answer with its source, the picture, and what is missing. Saving a change fills the form again, so the picture and the answers always match.
4. **Approve.** The approval covers the posting, the form's structure, every answer and the CV version. It lasts 24 hours. Any change needs a new one. A choice the form made in advance is shown for review, and clearing it clears it on the form too.
5. **Submit** (`application.submit`). The worker claims the row, opens the form again, compares it, fills it, checks it and submits once.

## Who answers what

- Approved profile facts answer only questions that match as a whole. A similar question stays blank.
- The model may draft open questions from approved work and education facts, if the person ticks the box. Each draft quotes its facts, and a draft that cannot be traced is dropped. Contact details and the CV are not sent.
- Work permission, legal, pay, demographic and consent questions always stay with the person. A saved answer to one is offered, never filled in. Consent is never saved.

## When Karera stops

| What it meets | Result |
| --- | --- |
| CAPTCHA, sign-in, unreadable required field, unknown form | The person gets a link and answers to copy. Nothing is sent. |
| The form changed after the review | Nothing is sent. The person reviews it again. |
| No clear confirmation | "Check the result". Karera never sends it again. |

Karera never tries to get past a CAPTCHA. Most live forms carry one, so finishing by hand is the usual path. The person then says "I submitted it", and the tracker keeps the record.

## Settings

- `KARERA_APPLICATION_SUBMIT`: `on` (also when unset) or `off`. Off still allows preparing.
- `KARERA_BROWSER_CHANNEL`: `chrome` uses the installed Chrome. Empty uses the Chromium that comes with Playwright.

- `KARERA_EXPECTED_YEAR_WRITES`: `1` lets a person save an expected graduation year. Leave it unset while an older deployment uses the same database.

## Code and tests

`apps/web/server/applications` holds the flow, with one adapter version per provider in `browser/`. If a provider changes its page, add a new version there.

`browser/visit.test.ts` drives real Chrome against local copies of the forms. `applications.postgres.test.ts` covers ownership, stale approvals and duplicates, and needs `KARERA_DISPOSABLE_TEST_DB=1`. No test touches an employer's site.
