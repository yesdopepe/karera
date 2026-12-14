# Find job leads

In a protected Karera account, open **Find job leads** at `/account/leads`. Enter a role or keyword and, optionally, a phrase to match in the posted location. Leave both blank to browse.

- **Official posting** opens the employer’s board in a new tab for checking requirements and applying independently. Karera does not send applications, contact employers, or look up personal contact data from this page.
- Check **Employer sources** to see which boards responded. A partial result means some sources were unavailable. An empty successful search only covers the listed boards, not the entire job market. The screen shows at most 30 matches and feeds use a five-minute cache interval.
- A listed location is source text, not a decision about work eligibility. A remote posting may still limit where you can work.

This is a narrow job-discovery slice for [issue #6](https://github.com/yesdopepe/karera/issues/6). No Hunter, ATS submission, or email credentials needed.

For operator-run job history and the frozen benchmark input, see [Public job ingestion and frozen corpus](JOB_INGESTION.md).

For a general **Data Engineer** search, Karera matches the employer's role
title, preferring direct matches over a small set of related titles such as
ETL Engineer and Data Platform Engineer. It does not treat “database” as “data”
or substitute management openings. If none of the supported boards has a
match, widen the search explicitly rather than assuming an adjacent job qualifies.
