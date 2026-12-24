# Application field discovery and answer preparation

Karera reads the public [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html#retrieve-a-job) with a GET on an allowlisted board and numeric posting ID. It displays the provider’s required or optional flag per question group, plus known control kinds and published choice counts. A résumé upload and pasted résumé are alternatives in one group; hidden coordinates are not user fields. Location, compliance and demographic entries are kept separate where available. Unverified supplemental requirements are shown separately, not counted as optional. This is public metadata, not a guarantee about a hosted form’s conditional or dynamically revealed controls.

This page describes the question summary in chat. [Applications](APPLICATIONS.md) describes the pages that fill and submit forms.

The summary prepares supported answers from owner-approved data. An exact current-country-of-residence question can match a unique published choice, with a narrow Türkiye/Turkey spelling equivalence. Current location, nationality, authorization, consent, demographics, files and unsupported controls remain manual. The profile or form is never sent to a model on this path; no browser upload, write or submission to an employer occurs.

The Lever form reader reads static hosted form metadata separately from the posting API. It shows required, optional and unverified groups and prepares exact approved contact matches. Conditional, consent, upload and unsupported groups stay manual. For one supported Greenhouse open-text question, Karera quotes matching approved project evidence and flags missing details. It does not use an external model or make up missing facts.

Read-only verification on December 9, 2026: eight public GitLab postings yielded 76 required groups in the API comparison. With a synthetic profile whose only approved fact was Türkiye, six forms had one unique required residence option prepared as Turkey. This is not a hosted submission, full ATS accuracy result, or Lever benchmark.

For the combined Greenhouse and Lever replay, see the [15-form scorecard](../evaluation/q3/REAL_FORMS.md).
