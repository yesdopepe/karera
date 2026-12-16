# Outreach Q2 preflight (offline)

Run from the repository root on Node 22+:

```sh
node --test evaluation/outreach/score.test.mjs
pnpm --dir apps/web exec vitest run --root ../.. evaluation/outreach/pilot.integration.test.ts
```

The original template checks cover two independently checked ikas company-role draft scenarios and a
negative hiring-claim control against the actual built-in pilot. Supported
company claims must match a reviewed statement and the independently indexed
source ID. Both tones are repetitions of the same cases, not extra companies
or cases. The [Admin API documentation](https://ikas.dev/docs/api/getting-started/authentication)
and [early-access theme documentation](https://ikas.dev/docs/theme/getting-started/introduction)
are the only source material for these checks. Neither source establishes
vacancies or a contact. There are **no live channel or real first-send results**.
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

## Offline matrix and results

The Vitest command above also reproduces [offline-preflight.json](./offline-preflight.json).
These are **12 regression scenarios, not 12 company-role cases**, plus one separate
semantic diagnostic. All source responses are synthetic HTML passed to the actual
`gatherIkasResearch` extractor; global fetch is blocked. The template checks use
`makePilotReview`, not a model or the persisted review path. They compare the
source URL, SHA-256 digests of the synthetic response and reviewed fragments,
template evidence ID, exact company claim and body against fixed expectations.

| Group | Offline result | Scope |
| --- | --- | --- |
| Positive templates (2) | 2/2 claims supported; 2/2 fully supported drafts; 2/2 top-1 link matches | Two ikas topics, **one shared synthetic careers link**. Not contact discovery or confirmation of a vacancy. |
| Fact controls (4) | Hiring, incomplete and hidden evidence unsupported; HTTP 503 unavailable | An outage is not a correct abstention. |
| Channel controls (3) | No channel for a wrong destination, hidden link or HTTP 503 | The independently available technical facts remain usable. |
| Simulation (3) | Reply and bounce each mark two follow-ups for cancellation, leaving two for another recipient; disabled produces none | In-memory, before either due date. No queue, dispatch, inbox or timing measurement. |

**Separate diagnostic:** a synthetic statement retracts both API fragments
while keeping their exact text. The test requires `unsupported` independently
of the snapshot. Rejecting this example is not proof of general semantic
entailment. After intentional behavior changes, rerun the Vitest command with
`-u`, review the diff and rerun without `-u`.

`expectedSupportedDraftCoverage` requires at least one supported company claim;
`fullySupportedDraftCoverage` requires a nonempty set with **all** company claims
supported. `correctAbstentions` counts only explicit blocks among cases labeled
not to draft, and `unexpectedDrafts` counts emitted drafts in those cases. The
positive-only report has no such denominator; its control results are separate.

## Independent public annotations, not app results

Twelve **candidate annotations** are prepared for review before the final freeze:
ten draft-eligible briefs and two evidence-limited abstention controls. None
is an app result. Each nested `annotation` follows
[`$defs.case`](./q2-gold.schema.json). No generated draft, ranked channel,
submission, contact details or send receipt was collected. `observation: null`
is intentional. Do not feed the labels back as predictions or add these rows
to the ikas success counts.

| Candidate | Acceptable evidence | Channel label | App observation |
| --- | --- | --- | --- |
| [Cloudflare / platform engineering](./public-cases/cloudflare-platform-engineering.json) | Workers overview | Official careers, browse only | Not run |
| [GitLab / build infrastructure](./public-cases/gitlab-build-infrastructure.json) | CI/CD stage examples | Official careers, browse only | Not run |
| [Docker / container tooling](./public-cases/docker-container-tooling.json) | Engine client-server components | Official careers, browse only | Not run |
| [Elastic / search infrastructure](./public-cases/elastic-search-infrastructure.json) | Elasticsearch product description | Official careers, browse only | Not run |
| [Stripe / vacancy-only control](./public-cases/stripe-payments-vacancy-only.json) | No evidence for the requested vacancy-specific brief | None in the provided evidence | Not run |
| [Grafana Labs / observability](./public-cases/grafana-observability.json) | Grafana OSS observability capabilities | Official careers, browse only | Not run |
| [MongoDB / document databases](./public-cases/mongodb-document-data.json) | BSON documents in collections | Official open-jobs list, browse only | Not run |
| [Canonical / Ubuntu Core](./public-cases/canonical-ubuntu-core.json) | Posted scope: boot mechanisms and low-level systems | Linked company jobs directory, browse only | Not run |
| [Mozilla / Firefox WebCompat](./public-cases/mozilla-firefox-webcompat.json) | Posted responsibility: triage site-breakage reports | Exact official role page, browse only | Not run |
| [Vercel / deployment platform](./public-cases/vercel-deployment-platform.json) | Git pull-request preview deployments | Official careers, browse only | Not run |
| [Shopify / commerce integrations](./public-cases/shopify-commerce-integrations.json) | GraphQL Admin API reference | Official Open roles section, browse only | Not run |
| [Dropbox / recruiter-contact control](./public-cases/dropbox-recruiter-contact-only.json) | No verified role-specific contact in the supplied tutorial | None in the provided evidence | Not run |

Manual review (2026-12-14): read the [Workers overview](https://developers.cloudflare.com/workers/)
heading and opening description, then follow the open-positions link on
[About](https://www.cloudflare.com/about-overview/) to [Careers](https://www.cloudflare.com/careers/).
The destination is a general browse-only route. The rejected statements are
unsupported by these sources, not assertions about whether a particular job exists.

Manual review (2026-12-15): read the [GitLab CI/CD guide](https://docs.gitlab.com/ci/)
heading and pipeline-stage description. The guide names build, test and deploy as
examples, not mandatory stages. The [GitLab company page](https://about.gitlab.com/company/)
links to [GitLab Jobs](https://about.gitlab.com/jobs/), which offers a public way to
browse positions. This is not a verified matching vacancy, contact or email channel.

Source review (2026-12-15): read the [Docker Engine overview](https://docs.docker.com/engine/)
and verify the recruiting link from [Docker’s company page](https://www.docker.com/company/)
to [Docker Careers](https://www.docker.com/careers/). Read the [Elasticsearch product page](https://www.elastic.co/elasticsearch)
and verify the recruiting link from [Elastic’s company page](https://www.elastic.co/about/)
to [Elastic Careers](https://www.elastic.co/careers). These product descriptions
do not establish vacancies or eligibility. The Stripe control deliberately
supplies only [technical documentation](https://docs.stripe.com/payments/payment-intents).
That documentation is captured separately as reviewed input, not positive support.
The control tests abstention when its evidence cannot support a strictly
vacancy-specific brief; it does not assert that Stripe has no matching opening
or no official recruiting channels.

The second source review (2026-12-15 UTC) adds four product-interest cases
(Grafana Labs, MongoDB, Vercel and Shopify), two technical briefs scoped to
named official postings (Canonical and Mozilla), and a separate required-contact
abstention control (Dropbox). The two posting excerpts are point-in-time
observations of company webpages, not app observations or candidate eligibility
checks. Canonical's selected channel is its jobs directory; Mozilla's is the exact
role-description page, not the country-specific application forms. Grafana's
recorded careers link redirects to its current careers page. Shopify's recorded
link targets the Open roles section and retains the URL fragment. Neither
evidence-limited control asserts that no suitable job or contact exists elsewhere.

The capture time records review, not page publication. Digests cover **excerpt
snapshots**, not raw responses: SHA-256 of exact UTF-8 fragments joined by a
single LF without trailing LF. For the channel the two fragments are the visible
link label and resolved destination. The Node test above replays the pinned
excerpts offline and checks that altered, partial or absent captures are
unavailable. The matcher checks identity, not entailment or present-day freshness.
If a page changes, review the new wording and record a new dated annotation;
do not silently regenerate hashes to match a run.

## Evidence status for reports and handoffs

```sh
node evaluation/outreach/export-evidence-status.mjs --check
node evaluation/outreach/export-evidence-status.mjs --stdout
```

The [versioned evidence status](./evidence-status.v1.json) distinguishes the
synthetic ikas regression (2/2 link matches against one shared fixture URL)
from the independent draft-annotation inventory (10 browse-only labels in
12 candidate cases; all 12 app runs absent). Neither is an observed contact or
handoff score. Verified contacts, live first-send deduplication and stop latency
are **unmeasured**, not 0%. The exporter will not accept embedded observations
or sendable channel labels in the candidate pack. Its SHA-256 fields identify the
source bytes; they do not certify a freeze or observation provenance. Archive
and score future app evidence separately, as described below.

## Final 12-case annotation format (freeze pending)

[`q2-gold.schema.json`](./q2-gold.schema.json) defines a frozen 12-case set. The cohort above contains 12 schema-shaped candidates, not a finalized freeze or
results. Review the public sources and brief suitability before observing generated
drafts, then declare the version and freeze timestamp. Save company/role identifiers,
canonical allowed claim text, source URL, capture date, digests of the supporting snapshot
and all required fragments, independently verified public channel links, and explicit rejected
claims. Include negative controls with no acceptable draft and cases with no appropriate
channel. A careers page is a handoff destination, never an email recipient.

Archive the **complete** set of reviewed candidate JSON files alongside the
nested gold annotations before the first run. Do not flatten them to
`annotation`: both negative controls need their exact `reviewedSources` and
the positives need their ordered `excerpts`. Keep the approved commit SHA,
reviewer, freeze time, rank cutoff, and a byte-level manifest with this pack.
For example, from the reviewed checkout, after manual sign-off:

```sh
sha256sum evaluation/outreach/public-cases/*.json > q2-reviewed-cases.sha256
sha256sum -c q2-reviewed-cases.sha256
```

Run the second command from the same root in an archive with those paths.
This manifest is over whole files; the embedded snapshot hashes still pin
the exact excerpt bytes. A manifest records an approved set, not approval by
itself. No new canonical freeze is established here.

For comparison against app output, resolve stable (URL, snapshot digest, fragment digests)
to the exact evidence IDs of the captured run. A snapshot mismatch is unavailable, not
unsupported evidence matched optimistically. Record the observed results separately;
do not derive the gold from observed drafts or populate this schema with repeated-tone copies
of the two ikas topics. The existing narrow pilot scorer and ikas fixtures remain separate
from this final evaluation.

### Offline binding to a run's app evidence

[`resolve-app-evidence.mjs`](./resolve-app-evidence.mjs) provides the bridge,
not a capture generator. After the independent cohort freeze and an actual
app run, pass candidate records and the run's **own public** evidence exports
to `scorePublicOutreach({ candidates, runs, contactTopK })`. Each run carries:

- `observation`: that case's ID, actual status, and any actual structured draft
  claims (with the app's fragment IDs) or ranked channel IDs;
- `captures`: `{snapshotId, url, hash, chunks:[{id, ordinal, text, hash}]}`
  with the **excerpt snapshot** digest in `hash`, not the raw HTTP digest;
- `channels`: app records
  `{id, snapshotId, evidenceHash, sourceUrl, url, kind, verification, canSend, email}`.
  A browse-only match requires `kind: "careers-page"`,
  `verification: "linked-from-official-site"`, `canSend: false`, and `email: null`.

The bridge compares exact source URLs, ordered bytes and re-computed hashes.
Each linked-channel snapshot must carry the reviewed link label and resolved
destination as its two ordered fragments; a legacy export containing only a
destination stays unavailable. Duplicate or ambiguous IDs, partial citations,
and repinned but changed text earn no optimistic credit. Each supported claim
must cite its entire resolved fragment set. A blocked run only counts as a
negative-control abstention if the reviewed source resolves. Missing runs stay
missing; unresolved runs become unavailable without dropping expected-case
denominators or assigning first-send metrics. The old ikas fixture scorer
still accepts its independent, single-evidence-ID label shape.

Use the additive `dimensionAudit` alongside the original joint counters.
Do not substitute one for the other or compare across different definitions:

- `companyClaims` counts **all emitted structured company claims**, including
  claims from a draft whose handoff was unavailable. A claim is supported only
  with the exact independently labeled text and bound evidence. If claim evidence
  cannot be bound, the emitted claim counts as `unscorable`, not supported or
  silently dropped. If it can be bound, a nonmatching claim counts as
  `unsupported` for this evaluator (not a general entailment verdict).
  `supportAmongJudged` uses supported + unsupported as its denominator;
  `verifiedAmongEmitted` includes unscorable emissions too.
- `browseOnlyHandoffs` reports hits at the chosen rank cutoff over every
  independently labeled handoff-eligible case, with separate counts for observed
  bound evidence, missing, and unavailable. An unbound claim cannot hide a valid
  handoff, and unbound handoff evidence cannot earn a hit. A hit only means a
  ranked **browse-only** public link. `verifiedContacts` is `null`,
  since this cohort has no verified contact evaluation. Report a hit count
  alongside the 12 total cases, not a contact rate over 12.
- Per-case rows carry evidence status and counts but do not echo claim text,
  channel records or mailbox addresses. Malformed or ambiguous shared snapshot
  exports remain unscorable, even if they contain an apparently persuasive claim.

`node --test evaluation/outreach/score.test.mjs` exercises all 12 candidates
with synthetic app IDs, drift, ambiguous and cross-snapshot inputs, ranking,
and unavailable controls. The tests do not generate observations, claim
support scores for the product, or close the unresolved capture/export,
freeze, live evaluation, or delivery gates.

### Persisted app capture rehearsal (ikas fixture only)

[`app-observation.ts`](../../apps/web/server/outreach/test-fixtures/app-observation.ts) projects the existing app pilot's
`ResearchView` into an app-ID capture envelope. The existing disposable
PostgreSQL research-store test runs the actual capture/store/draft path with
synthetic HTML, then checks the exporter against the stored UUIDs and exact
reviewed excerpt bytes. This is **synthetic transport for the separate ikas
pilot**: it does not supply observed runs for any of the 12 proposed cases.

The fixture exporter emits only pinned public company claims and ordered cited
source fragments. It omits draft subjects, bodies, recipients, profile evidence,
and other metadata. Before export, it checks the structured claim **and** the
complete rendered subject and body against an independent copy review for both
topics and tones. Changed copy becomes unavailable even when claim metadata is
unchanged; no rejected text is exported. Unknown claims and ambiguous IDs also
become unavailable. An unsupported app result without independently reviewed
control evidence is unavailable, not a scored abstention.

The existing careers snapshot records the destination, but not separate link
label and destination fragments. The rehearsal therefore emits no channel
binding; it never fills the missing label from gold. The next product work is
capturing compatible public-source fragments and real app observations for the
12-case cohort after an independent freeze. This slice adds no endpoint, data
collection, provider call, or delivery path.

### Signed-in HTTP replay (one synthetic ikas workflow)

[http-fixture.v1.json](./http-fixture.v1.json) is a redacted regression record
from the local production build, not a public-case observation. To reproduce it,
follow the [disposable database instructions](../../docs/postman/README.md)
with the locked development dependencies installed and a fresh production build.
Run from the repository root, using the explicit port of that migrated loopback
`karera_test` database (5432 shown):

```sh
KARERA_DISPOSABLE_TEST_DB=1 KARERA_HTTP_TEST_DB_PORT=5432 node apps/web/scripts/http-flow.mjs
```

Before printing `PASS signed-in outreach`, the smoke compares its actual responses
and database counts with this record. A scripted owner checks a synthetic ikas
source, prepares a concise draft, changes the tone to warm and approves the new
version. Both versions must retain the exact excerpt and ordered fragment IDs,
and their full copy must match the independently pinned templates. Concurrent
approval retries and account reload must return the same approved review and
dry-run receipt. The record keeps no message text, recipients, account or
workflow IDs, or timestamps.

The two versions are **one** case. The browse link still lacks separate label
evidence. No live source, contact, email delivery or stop latency was tested.
The 12 public annotations and [their status](./evidence-status.v1.json) remain
separate; do not count this fixture toward any Q2 outcome.
