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

## Pending chat keyboard focus

With the same disposable HTTPS fixture, run `python evaluation/ui/pending-chat-focus.py`.
The browser holds a real signed-in Assistant request until focus moves, then releases it.
Both 390×844 and 1440×900 preserve that focus after the delayed reply and restore the
composer for a user who stayed with Send. Set `KARERA_UI_EVIDENCE_DIR` for screenshots;
`KARERA_UI_BASELINE=1` reproduces the old focus jump on the parent revision.
