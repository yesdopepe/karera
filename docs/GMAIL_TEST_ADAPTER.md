# Gmail controlled-test adapter (unwired)

This is an isolated contract, not a working Gmail integration. The signed-in source-backed outreach review is dry-run only; the old sample campaign is an internal fixture. Nothing imports this module into a route, UI, worker or scheduler. The module has no Gmail credentials, OAuth token exchange, real HTTP implementation, inbox access, automatic retries or follow-up behavior. Its tests inject only fake transports.

## When accounts and credentials are needed

| Stage | Requirements |
| --- | --- |
| Local implementation and classroom dry run | **No Gmail account or grant.** The product records a no-send receipt. The fake transport and [durable claim fixture](GMAIL_DISPATCH_FIXTURE.md) can verify behavior without real mailboxes. The remaining local gate is a separate, owner-bound Gmail review and approval path against a fake transport; the generic approval endpoint cannot decide it. |
| Staging OAuth preflight, no send | A dedicated Gmail sender authorizes the staging OAuth client with **only** `https://www.googleapis.com/auth/gmail.send`. No recipient inbox is needed for scope verification. The preflight does not prove which mailbox owns the grant or that Gmail API sending is ready. |
| One explicitly approved live test | Use the verified dedicated Gmail sender and one **distinct, controlled recipient inbox**. The recipient does not authorize the app or grant mailbox access. An operator checks receipt manually; approval of the exact test message and the durable one-use claim must exist before the real transport is called. |

## What the contract enforces

- The injected transport receives one JSON `POST` for [Gmail `users.messages.send`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send), with redirects forbidden. The message is [plain-text MIME encoded as base64url](https://developers.google.com/workspace/gmail/api/guides/sending), with exactly one fixed sender and one exact server-allowlisted test recipient. It supports no extra recipients, attachments or thread actions.
- An explicit, unexpired **Gmail controlled-test** approval must bind the canonical sender, recipient, subject and text via its hash. A normal dry-run receipt, a granted OAuth scope alone or approval of a different message is not authorization to send. The only accepted Gmail grant is [`gmail.send`](https://developers.google.com/workspace/gmail/api/auth/scopes); Gmail reading and modifying scopes are not allowed.
- A valid Gmail message ID means the provider **accepted** the request, not that the inbox received it. Timeouts, thrown transport errors, redirects, rate-limit responses, server errors and malformed success replies are treated as unknown. Provider response bodies and exception text are not included in the result. A single client instance consumes its attempt before invoking the transport and cannot retry.

## Gates before even one live test

1. Establish a protected staging deployment, enable Gmail API in the designated Google Cloud project, and configure an exact HTTPS OAuth callback. Verify the consent/testing setup and permitted test user in that **separate** Gmail-only consent flow, not the ordinary Karera sign-in. Provision only the dedicated sender grant. Verify the actual mailbox identity and the actual grant scopes server-side; do not trust a UI-submitted sender. Keep secrets and encrypted grants in staging secret storage, not Git, chat or logs.
2. Verify the exact separate inbox is explicitly controlled and authorized for the test; set it in a server-owned allowlist. Fix the campaign to one approved message. Render and present the exact sender, recipient, subject and text before requesting separate, explicit approval to **send one real test email**. Retrieve that decision from trusted storage, check ownership and freshness, compare its hash against the current payload, and refuse cancellation, stale, changed, cross-account or dry-run decisions. Pin a short expiry no greater than 24 hours.
3. Atomically reserve a durable one-use dispatch attempt by the immutable approval ID **before** invoking the adapter. Record final state without storing message body, tokens or provider diagnostics in audit logs. An in-memory guard or MIME `Message-ID` alone does not prevent duplicate sends across requests, instances or restarts. The actual credential-bound transport must honor timeout/abort, disable redirects and make only one request, with no automatic refresh-and-resend.
4. Before connecting that real transport, verify secret-free fake tests and app-level behavior for denied scopes, wrong sender/recipient, changed payload, isolation, cancellation racing approval, duplicate requests and process restart. An unknown provider outcome is a stop condition: reconcile manually in the controlled sender and recipient inboxes, verify one intended delivery, and do not resend using the same approval. Automatic follow-ups and inbox reading remain off.

Local fake-only contract test: `pnpm --filter @karera/web test server/outreach/gmail-test-client.test.ts`.

## No-send OAuth preflight

On a trusted staging operator machine, use a **dedicated** Google Cloud OAuth client with Gmail API enabled, the exact staging callback registered, and the dedicated sender listed as a consent-screen test user (for an external app in Testing). Provision a grant through that client for `https://www.googleapis.com/auth/gmail.send` only, with offline access and without combining it with ordinary Karera sign-in. Keep the refresh token and client secret in the approved staging secret store. Do not ask for a Gmail password, upload secrets, or paste any grant data into chat. Google may [expire external Testing refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration).

Once staging already provides `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` to a private server-side shell, run this opt-in check:

```sh
KARERA_GMAIL_GRANT_CHECK=staging node scripts/check-gmail-grant.mjs
```

The [Google refresh-token endpoint](https://developers.google.com/identity/protocols/oauth2/web-server#offline) is the only network destination. It does not call Gmail, read or send messages, follow redirects, or retry. The script prints only a redacted status, with a nonzero exit code unless Google confirmed exactly the send-only scope. A missing returned scope fails closed. A rejected grant requires checking expiry/revocation and, if needed, reauthorizing from the dedicated sender. A rejected client requires checking the staging client configuration without printing its values.

**Scope confirmation is not identity or send readiness.** This script does not verify the sender mailbox, Gmail API enablement, or inbox receipt. A trusted server-side record must bind the provisioned grant to the dedicated sender; neither a configured email address nor a successful refresh is proof. An explicitly authorized recipient, an immutable approval and a durable one-use claim are still required. Nothing in the application invokes this command.

Run the preflight fixture suite with `node --test scripts/check-gmail-grant.test.mjs`. The tests call neither Google endpoint nor Gmail.
