# Outreach campaign dry-run module

Sign in and open `/account/outreach/campaign`. This is the next step after the [signed-in outreach pilot](OUTREACH_PILOT.md), using fixed recipients and durable dry-run reviews only. It does not connect Gmail.

## Review flow

1. Select one to three fixed `example.com` sample inboxes, a draft tone and zero to two hypothetical follow-up days. Click **Prepare drafts** and inspect the messages and evidence. The initial drafts reuse a curated ikas product fact (GraphQL Admin API or early-access themes). The review shows the exact source-backed sentence and does not claim a vacancy or verify a recipient.
2. **Edit plan** creates a fresh review and invalidates the old version without extending its 24-hour expiry. Follow-ups are labeled “only if no reply”; the application does not look for replies.
3. Click **Approve dry run** to save a simulation receipt, or reject or cancel instead. The receipt reports `0 emails sent` and `0 jobs scheduled`. Reload the page to see the most recently created campaign and its receipt.

The signed-in page and same-origin JSON endpoint use the existing workflow and audit tables; no migration is needed. A workflow row lock serializes review edits, approvals and cancellation. The server derives ownership from the session and binds the current review ID and payload hash to the submitted decision. An exact approval retry returns the same receipt without another audit row. Draft bodies, recipient lists, and tokens are not written to audit rows.

## Verify

- Unit tests: `pnpm --filter @karera/web test server/outreach/campaign.test.ts`.
- HTTP smoke: from `apps/web`, with a built local server already running against migrated throwaway PostgreSQL, run `KARERA_DISPOSABLE_TEST_DB=1 KARERA_CAMPAIGN_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/campaign-http.mjs`. Supply the same loopback `DATABASE_URL` ending in `/karera_test` used by the server. This covers anonymous/peer denial, origin and fixture validation, stale review, concurrent approval/replay, and approval versus generic workflow cancellation. It creates and then removes synthetic test accounts.
- Browser check: while signed out, the app should redirect to sign-in. After signing in, prepare a two-recipient campaign, edit its tone, explicitly approve, then reload to confirm the same receipt. A second account must have its own empty campaign view.

## Before a controlled Gmail test

- Enable Gmail API in the Google Cloud OAuth project. Configure the consent screen, add a dedicated sender mailbox as an allowed test user when using Testing mode, and set the exact staging HTTPS callback on a web OAuth client. Request the narrow [`gmail.send` scope](https://developers.google.com/workspace/gmail/api/auth/scopes) through an explicit Gmail connect flow separate from sign-in. Keep the client secret and encrypted sender tokens in staging secret storage, never in chat, logs or git. [Google server-side OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server).
- Use a **separate, controlled recipient inbox** with a server-enforced allowlist and explicit approval of one exact message. The sample addresses above are not send targets. Check that exactly one intended test message was observed and retain only a redacted provider result and audit metadata. Do not submit a retry when its provider outcome is ambiguous; reconcile before sending a second time.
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
