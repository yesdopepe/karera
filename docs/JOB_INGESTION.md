# Public job ingestion and frozen corpus

Karera reads the published GitLab Greenhouse, Midas Lever, and Commencis Lever feeds. There is no ATS token, user search text, candidate data, or application write in these requests. For interactive search, see [Find job leads](FIND_JOB_LEADS.md); the display remains capped at 30. The operator command reads the complete bounded allowlist rather than the UI's first page.

## Operator commands

Start from a workspace with dependencies installed (Node 22 and pnpm 10); run these from the repository root. The snapshot path must be absolute or relative to `apps/web`, and must not already exist.

```sh
pnpm --filter @karera/web jobs:ingest --snapshot ../../evaluation/q1/public-job-corpus.v2.json --sample-per-board 8
```

Omit `--sample-per-board` to export all accepted observations. The sample selects each board's lowest SHA-256 of `q1-public-jobs-v1:` plus normalized stable ID, then orders the result by ID. It is reproducible for a fixed feed, not a representative sample of the job market. A new fetch has a new observation time and may see different postings. Keep the original committed export for evaluation rather than re-fetching it.

To persist on a database you've explicitly configured, run `pnpm --filter @karera/web db:migrate` first, then:

```sh
pnpm --filter @karera/web jobs:ingest --persist
```

This command uses `DATABASE_URL` supplied by the operator's environment; it does not copy secrets into the repository. The normal DB connection and remote TLS settings apply. No scheduled task or automatic database write on candidate search is enabled.

- Each source is a fixed HTTPS GET with a 15-second timeout, redirects refused, 5 MiB response and 500 rows maximum. Greenhouse's reported total is checked. Reject invalid titles, IDs, and URLs; omit ambiguous duplicate identities; retain acceptable rows. A source outage is reported separately from an empty result. A partially available capture can persist its observed rows, but cannot be frozen as a complete export.
- `jobs.source` plus `jobs.source_job_id` identify each source, board, and external job ID. A successful refresh updates the canonical posting URL and `last_seen_at`. Missing or failed feeds do **not** infer vacancy closure or deactivate rows.
- `job_versions.content_hash` hashes schema version, canonical URL, and normalized fields. Changes to the captured fields create a version, including edits to the bounded plain-text description; insignificant whitespace, tracking, remote response ordering, and provider timestamps are not versioned. Job versions keep first observation time (`fetched_at`) and most recent observation (`updated_at`); the most recently seen version is current. Reversion to a prior fingerprint reactivates that recorded content without a duplicated version. Stale and same-timestamp repeats cannot replace current data.
- The historical `raw_content` column contains a redacted, bounded public projection, not raw response bytes. Unknown markup and source metadata are not retained. No third-party content is trusted as an instruction. Job eligibility and application deadlines must still be checked with the employer.

## December 9 audit

The [v1 frozen corpus](../evaluation/q1/public-job-corpus.v1.json) holds 24 postings sampled from 259 observed: 232 GitLab, 19 Midas, and 8 Commencis. All sources reported success and no rows were rejected in this capture. The export contains public posting metadata and fingerprints, not company descriptions or inferred gold relevance labels. Use it as an input for independent Q1 labeling, not as Q1 test results.

Compared each sampled title, posted location, source/board, external ID, and canonical URL to a separately fetched official feed. All 24 matched after URL tracking removal and whitespace normalization; three GitLab titles had whitespace-only differences. This verifies captured extraction, not job availability, employment eligibility, or role fit. In particular, **Commencis Cloud Camp 2027** is a training program listing and **Join Midas - Talent & Culture** should not be assumed to be an engineering vacancy. Don't label either automatically based on its presence in a public job feed.

Manifest SHA-256 (compact JSON excluding its own `manifestSha256` property): `d22b4c862e6ae79be38e96a4ea2b094a6ad65d2f77cc0557aa31652b2057d3ab`.
