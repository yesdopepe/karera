# CV facts and experience dry run

From **Manage application facts**, open **Review work facts from a CV**. You can type facts or paste an excerpt. A browser-only rule reads explicitly labelled `Role:`, `Skills:` and `Project:` lines; it does not try to interpret an arbitrary document. Repeated labels with different values stay blank. Unsupported lines and obvious contact data are omitted. The paste box clears after extraction and is not part of the form sent to Karera.

Edit or remove suggestions, check the approval box, and select **Approve and save work facts**. Only the three reviewed fields are sent to the signed-in Karera application and stored if approved. Leave out contact details, identity numbers, and sensitive information. Work facts and approved contact details are separate records; either can be removed without changing the other or the rest of the profile. No raw CV is saved or sent to an AI provider or ATS.

Open a supported GitLab Greenhouse preview. For two explicitly supported project questions (a personally built release tool, or personally built AI-assisted code-review/testing tooling), Karera can copy a matching approved project fact as a draft. It shows the source and gaps and leaves the answer blank when a match cannot be verified. Other previews may show a separately labelled practice answer. A project draft is not counted as a ready required field. Chat and saved tasks show a count only; open the application review to see the current answer. Unrecognized employer questions, legal, consent and upload fields remain for the person. Karera never writes to or submits the employer’s form.

This slice does not parse PDF/DOCX, infer credentials or dates, verify a CV, or call a language model. Use a synthetic excerpt for a class walkthrough:

```text
Role: Junior Data Analyst
Skills: SQL, Python
Project: I built an AI-assisted code review and testing tool to prevent regressions. It reduced flaky test failures.
```
