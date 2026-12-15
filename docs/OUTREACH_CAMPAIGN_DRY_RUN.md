# Internal outreach campaign regression tests

The sample campaign page and HTTP endpoint were retired. The fixture-based domain and PostgreSQL tests below are **internal only**. No user-facing campaign exists yet, no prior review authorizes real mail, and nothing here connects Gmail. Single-draft [source-backed outreach](OUTREACH_PILOT.md) remains available in the signed-in workspace.

## Verify

- Unit tests: `pnpm --filter @karera/web test server/outreach/campaign.test.ts`.
- The signed-in HTTP smoke checks that the Assistant directs campaign requests to single-draft outreach, and that the old page and fixture API are absent.

## Before a controlled Gmail test

- Enable Gmail API in the Google Cloud OAuth project. Configure the consent screen, add a dedicated sender mailbox as an allowed test user when using Testing mode, and set the exact staging HTTPS callback on a web OAuth client. Request the narrow [`gmail.send` scope](https://developers.google.com/workspace/gmail/api/auth/scopes) through an explicit Gmail connect flow separate from sign-in. Keep the client secret and encrypted sender tokens in staging secret storage, never in chat, logs or git. [Google server-side OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server).
- Use a **separate, controlled recipient inbox** with a server-enforced allowlist and explicit approval of one exact message. Sample fixture addresses are not send targets. Check that exactly one intended test message was observed and retain only a redacted provider result and audit metadata. Do not submit a retry when its provider outcome is ambiguous; reconcile before sending a second time.
- Do not enable automatic follow-ups. The send-only scope cannot tell whether someone replied. A future sender needs a separate consented reply signal or an explicit human decision, along with reply/stop checks and scheduling controls. This dry run adds none of those permissions or behaviors.

## Trusted cancellation simulation

In a migrated disposable loopback PostgreSQL database, set `KARERA_RUN_CAMPAIGN_SIMULATION_TEST=1` and run `pnpm --filter @karera/web exec vitest run server/outreach/campaign-simulation.postgres.test.ts`. This internal test-only path persists owner- and receipt-bound synthetic reply/bounce decisions, deduplicates replay and records one audit event per affected synthetic recipient. Empty follow-up plans remain empty. All displayed due dates and cancellations are hypothetical; this path does not ingest provider events, enqueue jobs, send email or establish a cancellation latency target.

### Failure boundary: response lost after commit

The same PostgreSQL test discards the first synthetic bounce result, closes
its connection pool, reloads the store and replays the original event. A
separate connection checks that the first attempt committed one signal, one
workflow version increment and one cancellation audit. Replaying must retain
the original timestamp and receipt, leave the other recipient's plan unchanged
and create no campaign row. This is a cold module/pool replay, **not** an OS
crash or a provider retry. The operations worker observes state only. There
is no connected inbox, provider-event correlation or dispatch queue here, so
this test does not measure live cancellation latency or delivery deduplication.
