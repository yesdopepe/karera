# Karera conversational demo

Start with the [four-minute signed-in application demo](CLASS_DEMO_RUNBOOK.md). These **additional rehearsal checks** cover the [proposal](./proposal/230291603_YamenKASHKASH.docx) beyond that hosted test. Use only a disposable account, synthetic facts and fixed sample recipients.

1. **Search and follow up ([#9](https://github.com/yesdopepe/karera/issues/9)).** In a new conversation, send `Find data engineer jobs`, then `Remote` when asked about location. Check that the search retains the role and applies the location. Results depend on the public feed. Do not promise a particular opening.
2. **Optional recovery.** If the chat controls are available, choose **Save chat to account**, confirm the save, then **Start over** to clear the current tab. Reload and choose **Resume saved chat**. A [resumable application task](RESUMABLE_APPLICATION_AGENT.md) is a separate opt-in feature. Do not claim task recovery from a chat reload.
3. **Compare approved fields and drafts ([#12](https://github.com/yesdopepe/karera/issues/12)).** After the blank-profile demo, approve synthetic contact details and reopen a supported Greenhouse review. Point to the fields filled from the profile. Contrast those with the [project draft](APPLICATION_CV_FACTS.md), which always needs review, and with questions whose required status is unknown. Remove only the test facts you added.
4. **Campaign simulation ([#11](https://github.com/yesdopepe/karera/issues/11)).** Open `/account/outreach/campaign`, choose a sample recipient and **Prepare drafts**. Review the evidence and conditional follow-ups. Choose **Approve dry run** once. Reload and verify the same receipt, **0 emails sent** and **0 jobs scheduled**. The [campaign checks](OUTREACH_CAMPAIGN_DRY_RUN.md) test retries separately. A reload is not a second approval request.

## Optional provider preview

The classroom walkthrough can run without a provider configured. On a [provider-configured Preview](../apps/web/server/assistant/openai-intent.md), Karera uses AI by default for eligible job-search messages and shows the scope beside Send. It shares only recognized job-search words from the latest message. This is not open-ended LLM chat and does not enable employer submissions or email delivery.

## Not exercised by this demo

This walkthrough does not exercise external inference, voice, arbitrary CV document parsing, general-purpose free-text drafting, ATS submission, Gmail delivery, real recipients, or scheduled follow-ups. Lever has a separate read-only review for supported public forms. The [frozen Greenhouse/Lever replay](../evaluation/q3/REAL_FORMS.md) is not live browser autofill or evidence that the required-field target has been met. Provider secrets belong in approved secret settings, not source, logs or chat.
