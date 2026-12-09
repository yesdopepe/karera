# Career conversation preview

- Open `/account/assistant` while signed in. The current transcript stays in the tab by default. **Save chat to account** explicitly stores one copy of completed messages/replies. After reload, use **Resume saved chat** to restore it. **Update saved copy** is manual; **Start over** only clears this tab. **Delete saved copy** removes the account copy after confirmation without clearing this tab.
- `POST /api/assistant` requires the account session, an allowed workspace Origin, and a bounded JSON list of that conversation’s user turns. A request cannot select a profile owner; the saved-profile existence check uses the session user. Requests and replies are not persisted by this feature.
- `KARERA_ASSISTANT_MODE=deterministic` is the default. It runs local conversation rules without calling a provider. If optional OpenAI interpretation is configured and the user opts in for a single eligible job-search message, the provider receives only a projection into a closed vocabulary. No raw conversation or profile contents are shared. Leads, applications, and outreach open separate review pages. The chat does not fetch live listings, submit applications, or send email.
- The [optional OpenAI adapter](./openai-intent.md) enriches only existing local lead filters. It cannot choose URLs, tools or actions. The local flow is always available without consent. An optional future voice client can use the same reviewed intents without changing these permissions.
- Saved copies use account-owned rows with a limit of 12 exchanges and a revision to reject stale writes/deletes. The UI does not load the saved transcript until you choose Resume. Saved copies are separate from the candidate profile and have no automatic expiry. A chat list, audit trail, background workflow resumption, and account-level retention controls remain separate work; this preview does not complete Karera issue #9.

Run configuration and transport tests with `pnpm --filter @karera/web test server/assistant`. The route also needs the normal Karera session and database configuration.

## Saved application task

In enabled non-production environments, **Saved application task** runs a read-only LangGraph workflow. It records the authenticated owner's task ID before writing a PostgreSQL checkpoint. Reload the page to recover a location question, a review, or a failed read. **Resume saved task** retries the unfinished read without repeating nodes already checkpointed. **Remove saved task** also removes its checkpoints.

**Tool activity and sources** shows the checked job boards, selected employer listing and a bounded result for each read. It never contains personal field values, unknown provider URLs or raw tool exceptions. Search-source detail is not available for checkpoints created before this feature. The location prompt is a clarification interrupt, not approval to apply.

The application workflow cannot submit, upload documents or send email. Approve, edit and reject for outreach are handled separately by the persisted campaign review; its approval records a dry-run receipt only. This does not implement a LangGraph interrupt for live actions.

The authenticated HTTP smoke verifies trace sources, peer isolation and rejection of application submission commands. The PostgreSQL checkpoint test verifies restart, read failure recovery, duplicate resume and tool-error redaction.
