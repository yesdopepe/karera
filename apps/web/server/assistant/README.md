# Career conversation preview

- Open `/account/assistant` while signed in. The browser keeps a transcript only in component state. Reload or **Start over** to clear it.
- `POST /api/assistant` requires the account session, an allowed workspace Origin, and a bounded JSON list of that conversation’s user turns. A request cannot select a profile owner; the saved-profile existence check uses the session user. Requests and replies are not persisted by this feature.
- `KARERA_ASSISTANT_MODE=deterministic` is the only supported mode and is the default. It runs local conversation rules, not a language model. Nothing is sent to a model provider. Leads, applications, and outreach open separate review pages. The chat does not fetch live listings, submit applications, or send email.
- Keep provider work behind the `AssistantProvider` contract. A future natural-language provider should return constrained intents to an allowlisted dispatcher, with an explicit consent/data minimization design before sharing user text, no independent send authority, and deterministic fixtures in CI. An optional voice client can use the same reviewed intents without changing these permissions.
- Durable account-owned conversation state, an audit trail, and workflow resumption are separate work; this preview does not complete Karera issue #9.

Run configuration and transport tests with `pnpm --filter @karera/web test server/assistant`. The route also needs the normal Karera session and database configuration.
