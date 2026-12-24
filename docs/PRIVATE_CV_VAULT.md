# Saved CV file

Signed-in users can save one original PDF or DOCX (up to 3 MiB) under **Settings → CV and details**. Choose the file, confirm private storage, then save. Replace and remove affect only that file. Importing a CV elsewhere to suggest details does not save the original.

Saving the file does not approve facts or send it to an AI provider. Karera attaches it to the forms it prepares, and an employer receives it only when the person approves that [application](APPLICATIONS.md). An approval names one version of the file, so a replaced or deleted CV stops the submission. The format check is not a malware scan; store only a file you trust.

## Rollout

1. Apply Drizzle migration `0003_candidate_resumes` to the intended database using the established migration connection. The backend must use the table owner or a role with equivalent trusted server-only access. The vault table has row-level security enabled, no public policies, and does not participate in generic profile APIs.
2. Use a synthetic CV and two test accounts to verify consent, owner-only download, replacement invalidating the old download, and removal. Use the normal trusted account origin. No new external keys or storage service are required.

Only the signed-in owner can fetch an attachment, revision URLs do not grant access, and responses are not cached. The backend retains one live copy. Removal takes effect immediately in the app; database backup retention is governed by the deployment. Account deletion cascades to the saved file.

Design references: GOV.UK File upload for accepted formats, size, error recovery (https://design-system.service.gov.uk/components/file-upload/); Carbon File Uploader for clear selected/uploaded states (https://carbondesignsystem.com/components/file-uploader/usage/). Karera keeps a single native file input instead of a generic drop zone and adds explicit storage consent.
