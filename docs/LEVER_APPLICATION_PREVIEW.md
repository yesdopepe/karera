# Lever application preparation (review-only)

1. Sign in and open **Assistant**, then ask for product jobs in Istanbul.
2. On a supported Midas or Commencis result, choose **Review Lever form**.
3. Review the detected required, optional and unverified questions. Karera prepares copyable values only when the published control exactly matches an approved profile fact. It never substitutes account identity.
4. Open the official form to check conditional requirements, uploads, consent and eligibility. Karera does not enter anything into the employer form or submit it.

The [Lever Postings API](https://github.com/lever/postings-api#introduction) does not expose custom questions. Karera therefore reads the allowlisted public apply page using bounded HTTPS GETs without redirects or credentials. It parses the static HTML without executing scripts or loading subresources. If the form cannot be verified, the generic contact checklist is explicitly not an employer form.

The [read-only benchmark](../evaluation/q3/REAL_FORMS.md) measures static form detection and exact prepared suggestions. It does not establish correctness on browser-only or conditional controls.

### Expected graduation year, staged rollout

An approved in-progress bachelor’s graduation year is distinct from a completed degree.
Only the verified Midas year control can use it, and only when a separate required
“Highest Degree Completed” control exists, the employer offers the exact current or future
year, and the form does not restrict the year to completed degrees.
The year stays eligible through its UTC calendar year. Afterward it is left blank for review, never treated as a completed degree. The highest
degree stays manual. The year remains a private preview suggestion, not a submission.

Writes are off by default. Keep `KARERA_EXPECTED_YEAR_WRITES` unset for a database
that still serves older deployments with the strict V1 profile reader. After
upgrading every deployment using that database, or on an isolated test database,
set the server-only variable to `1`. No migration is needed. The current reader
understands both existing profiles and the opt-in year. Removing approval removes
both together.
