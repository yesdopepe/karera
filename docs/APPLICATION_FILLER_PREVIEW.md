# Application filler: fixture-only preview
This is the first slice of [issue #12](https://github.com/yesdopepe/karera/issues/12). It uses a synthetic profile and a local Greenhouse-style form, not a real job opening or the signed-in user's profile.

1. Sign in to Karera and open **Preview application answers** from **Your account**.
2. Check the five suggested answers. **Copy** places one answer on the clipboard; if the browser does not allow it, the answer remains selectable.
3. Review the three required blockers: missing phone, manual resume, and manual work-authorization question. Karera does not infer answers or select files.

No ATS credentials, browser automation, uploads, employer contact, or submission. The deterministic mapper uses fixed field IDs with matching types and never guesses by label. Run `pnpm --filter @karera/web test` from the repository root to verify mapping, blanks, invalid values and unsupported fields. This is not evidence of live Greenhouse or Lever form compatibility.
