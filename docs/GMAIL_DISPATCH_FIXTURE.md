# Controlled Gmail dispatch claim fixture

This internal experiment uses the existing PostgreSQL workflow and approval rows; it requires no migration. It has no app route, worker, connection to a Gmail mailbox or production dispatch configuration. The dedicated workflow/approval and synthetic provider are seeded only by the test. Generic approval, single-draft review and campaign dry-run approval never authorize a Gmail send.

The fixture is off by default. Its internal caller must explicitly provide a synthetic policy for one owner and the fixed non-deliverable mailbox pair. Even a correctly hashed, approved payload for a different sender or recipient is rejected before reservation. The reservation locks the workflow and approval, validates ownership and the active decision, hashes the stored exact message, and commits the single-use claim before invoking the fake provider. A second worker cannot take the claim. A claim without a recorded result is unknown, including cancellation after reservation, worker death before calling the provider, or an unavailable receipt write. A stored provider acceptance is not proof of inbox delivery. Unknown is a stop condition, not a retry instruction. The ledger retains a random claim identifier, but no OAuth token, message text, or raw provider error.

The disposable test exercises seven cases: a persisted pending fixture review can be decided only by its owner against the current payload, then a fresh worker can claim and record the fake effect once; invalid or cancelled approval does not invoke the provider; disabled, misconfigured and mailbox-mismatched fixtures leave no claim or provider call; a worker blocked behind an uncommitted cancellation observes the cancellation after commit, with no claim or fake dispatch even when a fresh worker retries; a fresh connection observes an in-flight claim and cannot send twice; a timed-out fake provider accepts late without causing a second attempt; and closing the original connection pool after fake acceptance leaves no invented stored receipt. These are process-independent database checks using separate pools, not an OS crash, actual provider reconciliation, or proof of end-to-end exactly-once delivery.

Run against a fresh, migrated disposable database named `karera_test`. Use a literal loopback address and an explicit port matching the separate opt-in below. The DSN accepts only URL-safe fixture user/password values and no query or fragment. CI instead pins its disposable `karera` service to port 5432:

```sh
KARERA_DISPOSABLE_TEST_DB=1 KARERA_RUN_GMAIL_DISPATCH_FIXTURE_TEST=1 \
  KARERA_GMAIL_DISPATCH_FIXTURE_DB_PORT=36544 \
  pnpm --filter @karera/web exec vitest run server/outreach/gmail-dispatch-claim.postgres.test.ts
```

The offline `server/outreach/test-fixtures/gmail-review.test.ts` rehearsal checks the pure
pending-to-decision boundary for an exact owner, immutable message digest, fixed synthetic
mailbox pair and short expiry. It has no persistence or ability to authorize dispatch by
itself. One PostgreSQL test links this transition to the existing synthetic-only claim with
a transaction written inside the test. The rest still seed dedicated decisions. No app
approval route, real provider connection or live delivery guarantee is added.

Before a live test, implement a trusted controlled-test approval action with exact payload and expiry, bind a send-only OAuth grant to the dedicated mailbox, confirm the exact allowed test recipient, and add operator reconciliation for unknown results. This fixture does not complete those gates or enable follow-ups.
