# Signed-in outreach pilot

This is the first dry-run milestone of [issue #1](https://github.com/yesdopepe/karera/issues/1), not the controlled Gmail send. Use the protected Preview or a local test database. The public classroom simulation at `/demo` is separate.

1. Sign in to a test account and open **Outreach pilot** from **Your account**.
2. Select **Create sample draft**. The app saves a pending review with the fixed `example.com` test recipient. Read the draft and its official ikas developer reference.
3. Select **Edit draft** and test the unsupported hiring claim. The app rejects it even though the same source is valid for the API claim. Choose the supported claim and change the wording to **Warm**, then **Save new version**. The old review can no longer be approved.
4. Select **Approve dry run**. The app saves one receipt and reports **0 emails sent**. Reload the draft or reopen the pilot from your account to recover the same receipt. A second signed-in account cannot read the first account's draft link.

The pilot offers two curated product facts from the official ikas developer portal: the [GraphQL Admin API](https://ikas.dev/docs/api/getting-started/authentication) and [early-access theme documentation](https://ikas.dev/docs/theme/getting-started/introduction). The review lists the exact sentence supported by the selected source and labels current openings and contact identity unverified. The evidence check is deliberately limited to these curated topics, not a general-purpose fact checker, lead finder, or claim about current openings. The app never sends or looks up email and requires no third-party API key. The test database and existing Karera login are sufficient.

## Test order

- Run the web unit tests to verify the curated claim and fixed test recipient.
- Run the authenticated HTTP flow against a migrated, disposable PostgreSQL database with `KARERA_DISPOSABLE_TEST_DB=1`, as in CI. The new pilot scenarios create drafts and first reviews through the API, without DB seeding. They check isolation, edit/reapproval, retry recovery, receipt/audit counts and the approval/cancellation race.
- Run the walkthrough in the protected Preview before presenting it.
