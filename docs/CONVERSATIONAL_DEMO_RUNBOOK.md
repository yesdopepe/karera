# Karera conversational demo

This slice connects three parts of the [submitted proposal](./proposal/230291603_YamenKASHKASH.docx):
the conversational agent ([#9](https://github.com/yesdopepe/karera/issues/9)),
application review ([#12](https://github.com/yesdopepe/karera/issues/12)), and
campaign approvals ([#11](https://github.com/yesdopepe/karera/issues/11)).
Use a synthetic account on the protected Preview. Do not use the public classroom
fixture to demonstrate authenticated workflows.

1. Sign in and open the assistant. Specify a role, then answer a follow-up about
   location. Confirm the follow-up refers to the role and the lead link opens
   the right search. The demo conversation uses a deterministic adapter, not an
   external language model. If migration 0002 is applied, use **Save chat to account** and **Resume saved chat** after reload; otherwise history stays in this tab and these controls are hidden.
2. Save synthetic application contact facts once with explicit approval. Open a
   supported Greenhouse lead and confirm the application review fills known
   fields without per-job typing. Leave unknown required fields, including
   unsupported or sensitive answers, for manual review. Withdraw your approved
   facts and confirm the next review no longer fills them. Use **Review work facts from a CV** to approve a synthetic project fact. If the posting shows one of the two supported questions, Karera copies the matching approved fact, shows its evidence, and keeps it marked for review. Try an unrelated project fact and confirm the answer stays blank. If the live posting no longer exposes the question, use the synthetic HTTP fixture rather than claiming a live match.
3. Open the campaign dry run with synthetic recipients. Inspect the draft and
   planned conditional follow-ups, then explicitly approve the simulation.
   Confirm the receipt shows zero emails sent and zero jobs scheduled.

Check that signed-out visitors cannot reach the authenticated screens, a second
account cannot see the first account’s facts, and mobile screens are usable.
Run unit and type checks first, then disposable PostgreSQL HTTP tests, then the
browser walkthrough against a production build and the exact protected Preview.

## Optional provider preview

The default walkthrough uses no external model. See [Preview-only model setup](../apps/web/server/assistant/openai-intent.md) to opt into limited model interpretation of job-search words. This is not open-ended LLM chat and does not enable tools or side effects.

## Not exercised by this demo

This walkthrough does not exercise external inference, voice, arbitrary CV document parsing, general-purpose free-text drafting, ATS submission, Gmail delivery, real recipients, or scheduled follow-ups. Lever has a separate read-only review for supported public forms. The [frozen Greenhouse/Lever replay](../evaluation/q3/REAL_FORMS.md) is not live browser autofill or evidence that the required-field target has been met. Provider secrets belong in approved secret settings, not source, logs or chat.
