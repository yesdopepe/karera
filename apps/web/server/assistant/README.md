# Career conversation preview

- Open `/account/assistant` while signed in. The browser keeps a transcript only in component state. Reload or **Start over** to clear it.
- `POST /api/assistant` requires the account session, an allowed workspace Origin, and a bounded JSON list of that conversation’s user turns. A request cannot select a profile owner; the saved-profile existence check uses the session user. Requests and replies are not persisted by this feature.
- `KARERA_ASSISTANT_MODE=deterministic` is the default. It runs local conversation rules without calling a provider. If optional OpenAI interpretation is configured and the user opts in for a single eligible job-search message, the provider receives only a projection into a closed vocabulary. No raw conversation or profile contents are shared. Leads, applications, and outreach open separate review pages. The chat does not fetch live listings, submit applications, or send email.
- The [optional OpenAI adapter](./openai-intent.md) enriches only existing local lead filters. It cannot choose URLs, tools or actions. The local flow is always available without consent. An optional future voice client can use the same reviewed intents without changing these permissions.
- Durable account-owned conversation state, an audit trail, and workflow resumption are separate work; this preview does not complete Karera issue #9.

Run configuration and transport tests with `pnpm --filter @karera/web test server/assistant`. The route also needs the normal Karera session and database configuration.
