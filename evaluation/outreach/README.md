# Outreach Q2 preflight (offline)

Run from the repository root on Node 22+:

```sh
node --test evaluation/outreach/score.test.mjs
pnpm --dir apps/web exec vitest run --root ../.. evaluation/outreach/pilot.integration.test.ts
```

The tests cover two independently checked ikas company-role draft scenarios and a
negative hiring-claim control against the actual built-in pilot. Supported
company claims must match a reviewed statement and the independently indexed
source ID. Both tones are repetitions of the same cases, not extra companies
or cases. The [Admin API documentation](https://ikas.dev/docs/api/getting-started/authentication)
and [early-access theme documentation](https://ikas.dev/docs/theme/getting-started/introduction)
are the only source material for these checks. Neither source establishes
vacancies or a contact. There are **no channel or real first-send results**.
This is not the 12-case Q2 evaluation.

The scorer reports claim support among emitted company claims alongside expected
draft coverage and supported-draft coverage, so withholding everything does
not look like a perfect system. Contact and channel hits are assessed at a
prespecified rank cutoff over cases with independently labeled suitable choices.
Missing/unavailable observations remain visible. Empty denominators produce
`null`, not 0% or 100%. Use opaque case/channel/receipt IDs rather than personal
details in the input; no private email, raw body, or Gmail key is needed.

The integration also checks that resubmitting the same dry-run approval returns
one existing receipt, and explicitly cancelling a **pending** review blocks
approval. A dry-run receipt records **zero emails and zero scheduled jobs**.
This is not delivery deduplication or reply-triggered cancellation. Before
claiming the cancellation target, add a durable reply-ingestion path, verified
thread correlation, and observable scheduled-job cancellation, then measure
elapsed time from signal receipt to committed cancellation under duplicate and
concurrent events. Before claiming first-send deduplication, supply independently
observed controlled-send receipts under stable logical first-send IDs; replaying a
log row for the same provider receipt is not a duplicate delivery.

For the final Q2 evaluation, freeze all 12 company-role cases, label the
expected suitable contact or official channel and support for each **verifiable
claim** outside the generator, and capture source/version/timestamp. For novel
wording a human adjudicator must map claims to these independent labels; the
scorer only normalizes whitespace/Unicode and does not infer entailment.
