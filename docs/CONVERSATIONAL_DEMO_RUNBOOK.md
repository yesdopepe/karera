# Karera conversational demo

Start with the [four-minute signed-in application demo](CLASS_DEMO_RUNBOOK.md). These **additional rehearsal checks** cover the [proposal](./proposal/230291603_YamenKASHKASH.docx) beyond that hosted test. Use only a disposable account, synthetic candidate facts.

1. **Search and follow up ([#9](https://github.com/yesdopepe/karera/issues/9)).** In a new conversation, send `Find data engineer jobs`, then `Remote` when asked about location. Check that the search retains the role and applies the location. Results depend on the public feed. Do not promise a particular opening. The chat shows the active filters and has controls to refine the search or prepare a preview for a listed Greenhouse job.
2. **Optional recovery.** If the chat controls are available, choose **Save chat to account**, confirm the save, then **Start over** to clear the current tab. Reload and choose **Resume saved chat**. A [resumable application task](RESUMABLE_APPLICATION_AGENT.md) is a separate opt-in feature. Do not claim task recovery from a chat reload.
3. **Compare approved fields and drafts ([#12](https://github.com/yesdopepe/karera/issues/12)).** After the blank-profile demo, approve synthetic contact details and prepare a job in [Applications](APPLICATIONS.md). Point to the fields filled from the profile. Contrast those with the [project draft](APPLICATION_CV_FACTS.md), which always needs review, and with questions whose required status is unknown. Remove only the test facts you added.
4. **Source-backed outreach draft ([#11](https://github.com/yesdopepe/karera/issues/11)).** In the Assistant, open Outreach and use public-source research to prepare a single draft. Check its cited evidence and review the draft without sending it. To send it, follow [Campaigns and Gmail](CAMPAIGNS.md).

## Optional provider preview

The classroom walkthrough can run without a provider configured. On a [provider-configured Preview](../apps/web/server/assistant/openai-intent.md), Karera uses AI by default for eligible job-search messages and shows the scope beside Send. Try `Find remote data engineer or data analyst jobs`. A supported model can prompt you to choose one of the two roles. Select the role and check that the next search keeps the remote filter. If the provider is unavailable or its response is unsupported, Karera still offers the same two choices from the words you typed, without crediting the model. Only recognized job-search words from the latest message go to the provider. This is not open-ended LLM chat and does not enable employer submissions or email delivery.

## Not exercised by this demo

The core walkthrough does not exercise external inference unless you run the optional provider check. It does not exercise voice, arbitrary CV document parsing, general-purpose free-text drafting, Gmail delivery, real recipients, or scheduled follow-ups. Do not submit a real application in class. The [frozen Greenhouse/Lever replay](../evaluation/q3/REAL_FORMS.md) is not live browser autofill or evidence that the required-field target has been met. Provider secrets belong in approved secret settings, not source, logs or chat.
