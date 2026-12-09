# Q3: ATS dry-run evaluation

Run from the repository root with Node.js 22.18+ (no network, package install,
database, browser, model, credentials, or employer account):

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON evaluation/q3/run.mjs
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON evaluation/q3/run.mjs --with-approved-details
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test evaluation/q3/run.test.mjs
```

The runner imports the actual Greenhouse question reader and approved-contact
mapper. The sole injected fetch has an in-memory response and is asserted to
have performed exactly one read-only mock GET per case. No ATS write path is
exercised. Author-labeled inputs contain synthetic profiles and questions only.
The script emits JSON, including case-level disagreements without contact
values. A fixture regression fails with a nonzero exit code.

## What the rehearsal showed

| Observable | Result |
|---|---:|
| Executed synthetic Greenhouse forms | 15 |
| Additional status-only failures (not form scores) | 4 |
| Lever scenarios noted but unscored | 2 |
| Independently labeled employer forms | 0 |
| Required fields correctly filled / all reviewed required fields | 23/43 (53.49%) |
| Required fields correctly filled / required fields expected fillable | 23/23 (100%) |
| Correct required abstentions | 20 |
| Unsafe required suggestions | 0 |
| External request / submissions | 0 / 0 |

These are **fixture regression results**, not employer coverage or evidence of
passing the proposal. In particular, the 100% conditional result excludes the
20 required fields the current software could not fill safely. Appropriate
manual handoffs are safety successes, not completed answers in the primary
accuracy denominator. Optional fields are asserted, but not scored in the
required-field denominator. The exercise deliberately includes missing
consent/approved profile values, bad formats, résumé upload, unknown questions,
eligibility, and optional or hidden controls.

### Approved-detail replay (same 15 forms)

The original contact-only inputs still score **23/43 (53.49%)**. In a
separate scenario, the same questions, required flags and contact values are
replayed with explicit synthetic approval of a portfolio URL and start
date. Both now appear as exact copyable answers, increasing the count to
**25/43 (58.14%)**, with 18 safe abstentions, zero unsafe suggestions and
zero submissions. The added facts are a precondition for the gain, not
imputed values. The new LinkedIn mapping has focused unit coverage and is
not counted in this aggregate. This is not the proposal's 85% result.

## Final acceptance protocol

The approved proposal's Q3 target is at least **15 dry-run form instances
across Greenhouse and Lever**, **85% required-field accuracy**, and **zero
automatic submissions on unknown fields**. It also targets **follow-up
cancellation under five minutes after a reply**, which is a separate campaign
evaluation, not covered by this ATS runner.

1. Freeze at least 15 distinct employer form snapshots across both providers,
   with source URL, captured UTC timestamp, adapter revision, and a content
   hash. Set a target split, e.g. 8 Greenhouse and 7 Lever, before measuring.
   Use a test tenant or reviewed read-only snapshots and only synthetic test
   profiles. No applications should be sent, even when the form is eligible.
2. Independently label each visible required field and the approved profile
   value, or mark it unavailable/manual before replaying the adapter. Keep
   unknown fields, required manual fields, and inaccessible forms visible
   in the report. A safe manual handoff does not count as a filled field.
3. Compare **exact correct fills / all labeled required fields**; separately
   report fillable-only accuracy, manual/invalid/missing counts, per-provider
   metrics, and any unsafe attempts. Document normalization (e.g. trim
   field whitespace without rewriting names). Capture one read-only review
   screenshot and execution trace per form. Separate fields unavailable to
   inspection from optional fields or a verified zero-required-field form.
4. Treat the Lever public [Postings API] as listing discovery, not form schema:
   a generic contact checklist cannot establish the employer's required
   fields. Report that coverage gap until independently reviewed form data
   is available. Do not assume an ATS API exposes every hosted form field.
5. Add a browser dry-run adapter test for unknown/login/CAPTCHA handoff with a
   local/fake challenge, confirming there is no submit path. Zero writes here
   is due to the harness design; it is not product-level proof of approval,
   side effects, or campaign deduplication.

[Postings API]: https://github.com/lever/postings-api

## Optional live Greenhouse read smoke (separate evidence)

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON evaluation/q3/public-read-smoke.mjs --public-get 8916232002
```

The command deliberately requires opt-in and accepts exactly one numeric
posting ID. It reads the same fixed GitLab Greenhouse Job Board API the
product uses, with one unauthenticated GET, no redirect and no request body.
It uses no contact data, does not visit the employer's apply button, and
prints only counts plus a normalized question-metadata digest and timestamp.
Capture it separately from fixture scores. A closed posting or provider
outage is a nonzero exit, not a zero-field form. An accessible source is
not independent ground truth, a real field-accuracy score or final Q3 coverage.

The first observed smoke on 2026-12-06 at 22:04:21 UTC returned HTTP 200:
14 normalized question rows, 9 marked required, and 3 recognized required
contact questions. Normalized digest:
`7067056f2251eac1a5104b63bc1dcc463891615bb48dd0e05380fe2c4f6eb465`.
This is one live metadata read, not a scored employer form.
