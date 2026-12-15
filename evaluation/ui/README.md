# Career review UX baseline

Run `review-handoff.py` with Python Playwright and Chromium against a fresh **disposable local** Karera HTTPS stack. Start the app with `apps/web/scripts/career-agent-http-fixtures.cjs` preloaded, fixture model interpretation disabled, and the app's public/auth origins set to the exact HTTPS loopback origin. Never reuse a deployed database or a personal account. The check creates two synthetic fixture accounts.

```bash
KARERA_UI_DISPOSABLE=1 KARERA_UI_FIXTURE_ORIGIN=https://localhost:37046 \
  python evaluation/ui/review-handoff.py
```

Set `KARERA_UI_CHROMIUM` if using a preinstalled Chromium binary instead of Playwright's browser. The check rejects non-loopback origins, aborts off-origin browser requests, and doesn't follow a sign-up redirect. It verifies the actual typed chat → Greenhouse review flow, including a visible choice and confirmation button at 390×844 in both palettes. It also verifies no default answer, focus on question advancement, honest skip counts, no answer in chat/storage/network writes, preservation of the unrelated draft, and clear-on-close behavior.

## Next UX slice

The current composer is hidden when the review opens on mobile; the full form already shows the question in its first fold. To move only a supported question into the conversation:

1. Keep the existing exact Greenhouse/Lever route as the full-form fallback. Add an explicit chat-side presentation choice only for a uniquely validated Greenhouse job. Unsupported, unavailable or partially loaded forms must still expose the review without claiming a question is ready. Do not invent an inline Lever answer.
2. Mount the existing guided controls and question statuses under **one** job-scoped `ApplicantReviewSession`; don't mirror its answers into a second React state, the composer, `AssistantReply`, model input, saved chat, a profile, or browser storage. Reuse the authenticated provider data already loaded for the full form. Don't add a second lookup, submission path or guess.
3. Keep the job and source visible, offer a full-form view, and preserve review-only validation and confirmation/skip/edit/recheck/close semantics. Exercise switching to another Greenhouse job and Lever, focus/drawer behavior and new first-fold visibility at 390×844, while keeping the no-write assertions in this baseline.
4. Compare 390×844 and 1440×900 screenshots and get independent review before changing the default. A review control inside the visual conversation doesn't make its answer a chat message.
