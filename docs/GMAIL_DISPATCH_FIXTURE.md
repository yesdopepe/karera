# Controlled Gmail dispatch claim fixture

This internal experiment uses the existing PostgreSQL workflow and approval rows; it requires no migration. It has no app route, worker, connection to a Gmail mailbox or production dispatch configuration. The dedicated workflow/approval and synthetic provider are seeded only by the test. Generic approval, single-draft review and campaign dry-run approval never authorize a Gmail send.

The fixture is off by default. Its internal caller must explicitly provide a synthetic policy for one owner and the fixed non-deliverable mailbox pair. Even a correctly hashed, approved payload for a different sender or recipient is rejected before reservation. The reservation locks the workflow and approval, validates ownership and the active decision, hashes the stored exact message, and commits the single-use claim before invoking the fake provider. A second worker cannot take the claim. A claim without a recorded result is unknown, including cancellation after reservation, worker death before calling the provider, or an unavailable receipt write. A stored provider acceptance is not proof of inbox delivery. Unknown is a stop condition, not a retry instruction. The ledger retains a random claim identifier, but no OAuth token, message text, or raw provider error.

The disposable test exercises five cases: invalid or cancelled approval does not invoke the provider; disabled, misconfigured and mailbox-mismatched fixtures leave no claim or provider call; a fresh connection observes an in-flight claim and cannot send twice; a timed-out fake provider accepts late without causing a second attempt; and closing the original connection pool after fake acceptance leaves no invented stored receipt. These are process-independent database checks using separate pools, not an OS crash, actual provider reconciliation, or proof of end-to-end exactly-once delivery.

Run against a migrated, disposable loopback database named `karera_test`:

```sh
KARERA_DISPOSABLE_TEST_DB=1 KARERA_RUN_GMAIL_DISPATCH_FIXTURE_TEST=1 \
  pnpm --filter @karera/web exec vitest run server/outreach/gmail-dispatch-claim.postgres.test.ts
```

Before a live test, implement a trusted controlled-test approval action with exact payload and expiry, bind a send-only OAuth grant to the dedicated mailbox, confirm the exact allowed test recipient, and add operator reconciliation for unknown results. This fixture does not complete those gates or enable follow-ups.
