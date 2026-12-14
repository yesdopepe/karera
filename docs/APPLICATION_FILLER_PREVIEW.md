# Application answer previews

## Practice form
This is the first slice of [issue #12](https://github.com/yesdopepe/karera/issues/12). It uses a synthetic profile and a local Greenhouse-style form, not a real job opening or the signed-in user's profile.

1. Sign in to Karera and open **Preview application answers** from **Your account**.
2. Check the five suggested answers. **Copy** places one answer on the clipboard; if the browser does not allow it, the answer remains selectable.
3. Review the three required blockers: missing phone, manual resume, and manual work-authorization question. Karera does not infer answers or select files.

No ATS credentials, browser automation, uploads, employer contact, or submission. The deterministic mapper uses fixed field IDs with matching types and never guesses by label. Run `pnpm --filter @karera/web test` from the repository root to verify mapping, blanks, invalid values and unsupported fields. This is not evidence of live Greenhouse or Lever form compatibility.

## Real Greenhouse postings

Sign in, open **Find job leads**, and select **Preview answers** on a GitLab posting. This reads the public list of application questions from Greenhouse. Other boards still have their official posting links, but no live question preview yet. If a posting closes or its questions cannot be read, use the official posting rather than assuming the practice form matches.

Approve reusable contact facts once in **Manage application facts**. Karera uses only those saved facts to fill supported fields automatically, never the sign-in details. You can copy one answer at a time or withdraw the facts in settings. Karera does not forward the facts to Greenhouse, guess eligibility or demographic answers, upload documents, or submit the application. Unknown required answers stay marked for review. See [Application profile](./APPLICATION_PROFILE.md) for the approval and withdrawal flow.

For the signed-in demo, start **Find and prepare an application** on the Assistant page, answer the location prompt, then open **Review application answers**. The filled controls are a read-only Karera copy, not the employer’s form. **Recheck published questions** reloads the posting’s current public metadata and recomputes suggestions from the account’s current approvals. It does not evaluate unpublished questions or conditions that only run on the employer’s page. The disposable-PostgreSQL HTTP smoke exercises the flow with a fixture and checks that a changed field loses its previous suggestion.
