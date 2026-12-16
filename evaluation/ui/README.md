# Local application-question browser regression

Use a disposable seeded app with HTTPS loopback, the test provider fixture
(`apps/web/scripts/career-agent-http-fixtures.cjs`), and no live provider credentials.
The Python Playwright check creates synthetic users only, blocks non-loopback
browser traffic, and does not send any application, approval, or email.

```sh
KARERA_UI_DISPOSABLE=1 KARERA_UI_FIXTURE_ORIGIN=https://localhost:<port> \
  python evaluation/ui/review-handoff.py
```

Optionally set `KARERA_UI_EVIDENCE_DIR` to capture the selected job at desktop and
mobile widths in both palettes. Point the same runner at the unchanged app with
`KARERA_UI_BASELINE=1` to capture the previous split/full review. The changed
build must keep the draft and composer visible when opening the exact job’s
first prompt from a longer conversation. Include the read-only full fallback,
confirmation, skip/change, keyboard, and cross-job/provider reset checks in review.

## Source-backed job results in chat

With the same disposable prerequisites as CV onboarding below, run
`KARERA_UI_DISPOSABLE=1 bash evaluation/ui/onboarding-local.sh job-matches`.
This stubs public providers and checks both palettes at 1440×900 and 390×844.
The browser opens an exact Greenhouse or Lever row, then checks selection,
focus, the unsent composer draft and saved-chat restoration. It also checks
job title and source metadata in chat, embedded Find jobs, and standalone
Find jobs; exact review URLs; 44px minimum action targets; and that Back to
job results retains the query. The official posting stays a separate link.
It must not
issue external requests or submit an application. Set `KARERA_UI_EVIDENCE_DIR`
to save screenshots. No provider key is needed.

The Karera Product **Job results fallback** frame sets the scan order: title,
employer, location, and source. [Carbon’s structured list](https://www.carbondesignsystem.com/building-blocks/core/components/structured-list/guidelines)
informs the repeatable, easy-to-scan rows; a comparison table would be denser
than needed. [GOV.UK’s summary list](https://design-system.service.gov.uk/components/summary-list/#adding-actions-to-each-row)
informs clearly named, row-specific actions; the group remains a list of
jobs, not a key/value grid. Keep both Karera palettes without new dependencies.
The live Figma fallback still needs independent comparison with the current
route; a tested browser screenshot is not Figma Present verification.

## Saved chat in the workspace rail

Run `KARERA_UI_DISPOSABLE=1 bash evaluation/ui/onboarding-local.sh saved-chat-rail`
with the same local prerequisites and optional evidence directory. It checks
empty vs saved account state, no transcript read before Resume, privacy of unsent
messages, restoring through the mobile drawer, focus, and deletion across both
themes and viewport sizes. No provider key is needed.

## Pending chat keyboard focus

With the same disposable HTTPS fixture, run `python evaluation/ui/pending-chat-focus.py`.
The browser holds a real signed-in Assistant request until focus moves, then releases it.
Both 390×844 and 1440×900 preserve that focus after the delayed reply and restore the
composer for a user who stayed with Send. Set `KARERA_UI_EVIDENCE_DIR` for screenshots;
`KARERA_UI_BASELINE=1` reproduces the old focus jump on the parent revision.

## Signed-in CV onboarding privacy and acceptance

Run from a **disposable checkout** with no local `.env` files. Install the
repository dependencies with `pnpm install --frozen-lockfile`. The launcher
requires Node 22.13 or newer, Python 3 with Playwright and Chromium, PostgreSQL
server binaries (`initdb`, `pg_ctl`, `postgres` on PATH), curl and OpenSSL
(1.1.1 or newer). Use an unprivileged account (for example, Linux or WSL).

```sh
python -m pip install "playwright>=1.48,<2"
python -m playwright install chromium
KARERA_UI_DISPOSABLE=1 bash evaluation/ui/onboarding-local.sh
```

The launcher creates a separate, password-protected PostgreSQL cluster, builds
the app from the checkout, and runs it with a fresh auth secret behind ephemeral
HTTPS on IPv4 loopback. It does not accept an existing database or app origin.
The browser checks a fixture-only readiness header before creating synthetic
`example.invalid` accounts. It blocks off-fixture browser requests; the app
process rejects and records off-fixture fetch attempts. Temporary database,
TLS material, and app logs are discarded when the run ends. Use a writable
workspace-backed `TMPDIR` outside the checkout if the system temp mount is small.

The actual browser file picker reads generated PDF and DOCX bytes. The test
checks Skip, successful import and a failed replacement, editable suggestions,
explicit Save and Remove, persistence after reload, account isolation, and
opt-in Find jobs prefill without running a search. It fails if a browser write
happens before approval, if synthetic CV content or filenames enter a write,
or if the approved values are missing from the save. This is a local test
with synthetic files; it does not verify a hosted Preview, external providers,
or production privacy configuration.

The default matrix is 390×844 light and 1440×900 dark. Set
`KARERA_UI_FULL_MATRIX=1` for the other two palette/viewport combinations,
`KARERA_UI_EVIDENCE_DIR` to save screenshots, or `KARERA_UI_CHROMIUM` to use an
existing compatible Chromium executable instead of Playwright's default.

### Assistant chat actions

Run `KARERA_UI_DISPOSABLE=1 bash evaluation/ui/onboarding-local.sh chat-utilities`
with the same prerequisites as the onboarding test. The browser check covers lazy loading of the review queue,
keeping an unsent message, explicit local chat commands, and saving and reopening
a campaign plan across mobile/desktop and both themes. It disallows outbound
requests and does not create emails, recipients or scheduled follow-ups.

### Sign-in and account header

Run `KARERA_UI_DISPOSABLE=1 bash evaluation/ui/onboarding-local.sh account-shell`
to verify the same Karera wordmark and accessible Home link before and after
sign-in. A fresh synthetic user exercises protected redirects, real signup,
sign-out, and sign-in in both palettes at 390×844 and 1440×900. The keyboard
theme switch retains its selection through auth navigation. Set
`KARERA_UI_EVIDENCE_DIR` for before/after screen comparisons.
