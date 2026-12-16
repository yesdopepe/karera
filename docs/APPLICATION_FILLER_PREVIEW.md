# Application answer previews

## Open a signed-in review

1. Sign in and open **Preview application answers** from **Your account**. This opens the Assistant’s application workspace, not a practice form.
2. Choose **Find an opening**. On a supported result, select **Preview answers** for Greenhouse or **Review Lever form** for Lever. If the questions cannot be verified, use the **Official posting** link to check the employer’s form.
3. Use **Manage approved details** to approve or withdraw reusable application facts. Karera uses approved values only for matching fields in its own review, not your sign-in details. **Copy** transfers a single answer to your clipboard; if clipboard access fails, select and copy it manually.

The review uses public Greenhouse questions or supported public Lever forms. It does not fill the employer’s form, upload documents, contact employers, or submit applications. Unanswered required fields stay visible, and conditional requirements may differ on the employer’s form. In Greenhouse, **Recheck published questions** rereads public metadata and recalculates suggestions from current approvals. It cannot detect unpublished questions or conditions that run only on the employer’s page.

See [Application profile](./APPLICATION_PROFILE.md) for approving facts, [Lever application preparation](./LEVER_APPLICATION_PREVIEW.md) for the Lever path, and the [class demo runbook](./CLASS_DEMO_RUNBOOK.md) for the signed-in rehearsal and its offline fallback.

## Offline fixture evidence

The [Greenhouse matching test](../apps/web/app/account/application-preview/greenhouse/answers.test.ts) uses a synthetic six-field fixture. With approved test contact details it prepares **four answers** and leaves **two required fields** unresolved. With a blank profile it prepares **zero answers** and leaves **five required fields** unresolved. These are test counts, not an interactive practice screen, a promise for a selected job, or evidence that Karera writes into a live employer form.
