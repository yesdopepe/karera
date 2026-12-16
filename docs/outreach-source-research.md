# Official source check for the outreach demo

From a local migrated Karera app, sign in and open **Outreach pilot** → **Check official company evidence**.
The signed-in `outreach.research` mutation takes an enumerated ikas topic and tone. It does not
accept a company-supplied URL, free-form instructions, profile data or recipient.

1. Check the Admin API topic. The preview provides the approved company claim, the
   [developer documentation](https://ikas.dev/docs/api/getting-started/authentication), the
   captured date and the short fragments supporting the claim.
2. Check the storefront theme topic. It cites the separate
   [theme introduction](https://ikas.dev/docs/theme/getting-started/introduction) with the beta
   qualification intact.
3. Check the unsupported hiring claim. No draft can be prepared.
4. If confirmed by the exact Careers entry on the [official company site](https://ikas.com/tr/hakkimizda),
   the result recommends the [ikas Careers page](https://ikas.hrpanda.co/tr) for a person to browse.
   This is not a contact email, verified vacancy, or send authorization. When the official link
   cannot be confirmed, the app does not invent or guess a substitute.

The GET reader uses only fixed source URLs, never follows redirects, bounds time and bytes,
does not run page scripts and saves only the reviewed support fragments. Reads do not send
authorization headers, cookies, any user data, or any draft. Each saved snapshot records
source URL and capture time, the SHA-256 of the exact selected content, and the SHA-256 of
the original HTTP bytes. Evidence chunks store ordered text and their SHA-256 values.
An unchanged fragment set reuses its earliest snapshot and IDs. A confirmed careers
channel stores its source, verification basis and confidence against its snapshot; the
linked page itself is not called by the app. Company claims link by exact persisted chunk IDs.

## From checked evidence to a review

On a supported result choose **Review as dry run**. This creates a separate, signed-in
review using only the fixed synthetic pilot address. The original source preview still
has no recipient. The server takes only a topic, tone and public snapshot ID and reloads
the official URL, approved fragments, hashes and ordered chunk IDs from the database.
The approval hash covers the rendered draft and captured evidence. It attests to the
saved snapshot, not to the current contents of the live website.

1. Check that the source date, exact fragments and company claim are shown in the saved
   review. If the create response is lost, retrying the same source and tone returns
   the existing draft while its exact version is still pending and unexpired. No second
   review or audit row is written. A changed tone or snapshot is a different review;
   a cancelled, completed, expired or replaced version is not reused.
2. **Edit draft** can change the tone. It replaces the pending approval without
   extending its deadline. Changing the topic requires another source check.
3. **Approve dry run** and reload. The same receipt reports zero emails sent. If the
   evidence is missing or changed before approval, the pending review cannot be
   approved. A previously completed receipt remains readable.

On a shared Preview database, source-backed reviews use a versioned workflow
pointer (`pilot: "research-v1"`, `researchApprovalId`). Older sample-only
builds cannot open, edit or approve these through the outreach pilot. Both
formats retain the same protected action so the generic decision endpoint
also rejects them. Existing sample drafts keep their original format. Mixed
or unknown pointers are rejected; recreate any pre-version research fixtures
from the source check rather than downgrading their evidence.

Current documentation snapshots use `reviewed-fragments/v2`: the full reviewed
sentences and POST target have distinct content hashes from earlier substring
captures. The workflow pointer and the separate careers link check are unchanged.
Old pending reviews cannot be edited or approved here. Use **Check official sources
again**, then **Review as dry run** for a new review. Completed receipts remain
readable. Existing rows are not rewritten.

Exercise this path with public HTML fixtures and migrated, disposable loopback PostgreSQL
(`karera` or `karera_test`): `KARERA_DISPOSABLE_TEST_DB=1 pnpm --filter @karera/web test server/outreach/research-review.postgres.test.ts`.

No third-party contact provider is connected, no mailbox is verified, and no campaign
send is enabled. Future contact discovery providers can return
candidates through the read-only interface, but provider confidence must not authorize sends.
The [Q2 gold checklist schema](../evaluation/outreach/q2-gold.schema.json) defines the final
12-case format, not the completed evaluation.

## Opt-in live source smoke

With a **fresh, migrated, disposable** PostgreSQL database named `karera_test`
and `DATABASE_URL` pointing to its literal loopback address (`127.0.0.1` or
`[::1]`, no query options), run from the repo root:

```sh
KARERA_DISPOSABLE_TEST_DB=1 pnpm --filter @karera/web exec node --import tsx scripts/outreach-live-smoke.ts
```

This manual check uses a synthetic session directly against the tRPC router,
not browser login. It uses the real bounded GET reader, not the HTML fixtures.
For each supported topic it verifies evidence → synthetic draft → tone edit →
stale approval rejected → dry-run receipt → replay and reload, with one audit
record and zero emails. The optional official careers link is reported separately.
Discard the database afterward; it retains public snapshots. No Gmail, contact
vendor, AI provider, or production credentials are required.

An unavailable or unsupported documentation page makes the command exit nonzero;
it never switches to a sample draft. Slow cold TLS connections count against
the same 4 s budget as the app. A successful warm run does not establish cold
availability. The reader now expects the reviewed affirmative sentences and,
for the API, a matching POST example in code. Changed wording, duplicate support
or explicit withdrawal markers can block a draft pending review. These checks
are deliberately narrow, not proof of arbitrary text's meaning.

## Browse-only Docker research

The server-only [reviewed-source adapter](../apps/web/server/outreach/reviewed-sources.ts)
accepts only the fixed Docker container-tooling case. It checks the selected
[official Engine documentation](https://docs.docker.com/engine/) evidence
against the reviewed component description and optionally recommends the
[Docker Careers page](https://www.docker.com/careers/) when the exact link is
present on the [official company page](https://www.docker.com/company/).
Changed evidence yields no company claim; a missing or altered careers link
yields no recommendation. This proves neither a vacancy nor permission to contact.

Sign in, open **Outreach** (standalone or in Assistant), choose **Docker Engine
architecture (browse only)**, and select **Check sources**. The server reads
only the two fixed official source URLs using the same bounded redirect-denying
GET transport as ikas. Open the evidence excerpts or browse the confirmed careers
link. Docker results are not saved, do not create a review, and never enable
contact discovery or delivery. The ikas draft-review flow is unchanged.

**Download source check (JSON)** saves the reviewed claim, UTC check time, official
source URLs, reviewed excerpt text and hashes, and SHA-256 of the body bytes
read from each successfully checked source. It distinguishes a checked company
page without a confirmed link from a company page that could not be checked.
It never contains raw HTML, user data or contact addresses. It is reproducibility
metadata, not a signed receipt, archived source copy, or evidence of a vacancy.

Automated tests supply synthetic HTML to the same signed-in HTTP handler. A
fixture match is not an observed Q2 result; the cohort and score are not updated here.
