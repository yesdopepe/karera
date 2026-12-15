# Source-backed outreach

This is the first dry-run milestone of [issue #1](https://github.com/yesdopepe/karera/issues/1), not the controlled Gmail send. Use the protected Preview or a local test database.

1. Sign in and open **Outreach** in the career workspace.
2. Select a supported ikas topic and choose **Check sources**. Read the exact source fragments and open the official reference. If the source cannot be verified, no draft is prepared.
3. Save the source-backed draft for review. To change the tone, choose **Edit draft**, then **Save new version**. The previous review can no longer be approved.
4. **Approve dry run** records one review receipt and sends nothing. Reload the draft to recover the same receipt. A different account cannot read the draft.

The pilot offers two curated product facts from the official ikas developer portal: the [GraphQL Admin API](https://ikas.dev/docs/api/getting-started/authentication) and [early-access theme documentation](https://ikas.dev/docs/theme/getting-started/introduction). The review lists the exact sentence supported by the selected source and labels current openings and contact identity unverified. The evidence check is deliberately limited to these curated topics, not a general-purpose fact checker, lead finder, or claim about current openings. The app never sends or looks up email and requires no third-party API key. The test database and existing Karera login are sufficient.

## Test order

- Run the web unit tests to verify the curated claim and fixed test recipient.
- Run the authenticated HTTP flow against a migrated, disposable PostgreSQL database with `KARERA_DISPOSABLE_TEST_DB=1`, as in CI. The authenticated tests use source fixtures and create new reviews through the real research API. They check isolation, edit/reapproval, retry recovery, receipt/audit counts and the approval/cancellation race.
- Run the walkthrough in the protected Preview before presenting it.
