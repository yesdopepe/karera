# Q1: Reproducible comparison and trace scoring

The signed proposal requires 50 synthetic profiles, four methods, a fixed real
job corpus, 1–10 rounds of pairwise accuracy and learning-curve area, and
repeated seeds with 95% confidence intervals. Its targets: EIG beats at least
one strong baseline in learning-curve area; EIG round-10 accuracy ≥0.75.

This change provides **trace scoring, not the measured experiment**. Run the
mechanics tests with `python -m unittest discover -s evaluation/q1 -p test_scoring.py`.
The test trace is constructed to verify ties, paired AUC arithmetic and
held-out contamination checks. Its numerical outputs are not method results.

## Work to produce traces

1. Pin [#30's v2 generator and fixture][fixture] at commit
   `aecbf0c9c0dbf214ef6fa148633fb1f6dc131c70`. Canonical seed-401 fixture
   SHA-256: `85c3c71da66feb42025ed4b38e12e971f5ebeb8bfbe2c72b0606573fa6178e53`.
   Generate 50 balanced profiles per preregistered seed. Before scoring,
   freeze a **real** deduplicated licensed job snapshot with source IDs,
   version/hash, and labeled work mode, role family, seniority, market,
   and company type. Missing/unverifiable labels remain unknown; a
   listing saying “remote” does not establish applicant eligibility.
2. For a simple reproducible gold oracle, score each job by summing an
   evaluator-only profile's preference weights on exact dimension matches.
   Record non-tied labels and how many oracle pairs tied; do not resolve
   ties by job ID. If controlling preference noise or limiting dominant
   weights, preregister and report it as a separate sensitivity condition.
3. Separate the candidate pool and held-out comparisons before running any
   policy; canonicalize unordered pair IDs so reversal isn't a leak. Share
   initial profile observations, held-out pairs, update implementation,
   turn budget, and terminal tie handling. Hide oracle weights, profile
   identities, archetypes, held-out labels and pairs from policy inputs.
4. Compare `static_cv` (never queries), `fixed_form`,
   `freeform_llm` (actual pinned model selection), and `eig_llm`
   (structured LLM candidates scored by expected information gain). For the
   selector ablation, hold the candidate set, responses and updater fixed
   to isolate selection. Do not label a deterministic stand-in as an LLM
   baseline. Pin inference settings and log rounds, actual question count,
   repeats, token/latency data and failures separately.
5. Score completed traces with `python evaluation/q1/scoring.py trace.json`.
   The normalized trapezoidal AUC is computed over rounds 1–10. Truth
   ties are excluded; a prediction tie on a non-tied comparison earns 0.5.
   Aggregate over profiles, not independent pairs/turns. Bootstrap the
   paired profile-level AUC deltas within seed/archetype strata. Report
   all variants and intervals, including an adverse result. The scorer
   cannot prove methodology was followed: keep runner inputs, prompts,
   provenance and snapshots for the defense.

## Accepted trace shape

Root: `schema: "karera-q1-trace/v1"`, `job_corpus_ref`,
`job_corpus_sha256`, `freeform_model_revision`, `eig_candidate_model_revision`,
and `seeds` array. Each seed has `seed`, `profile_fixture_sha256`, and
`profiles`. Each profile has `profile_id`, `archetype`,
`held_out_pairs: [{"left":"j1","right":"j2","gold":1}]` and `policies`.
Each policy contains `candidate_pairs: [["j3","j4"]]` (union of every
considered/exposed job pair across rounds, not just questions asked) and
`predictions` (ten arrays matching the held-out array order). Sign +1 means
left wins, -1 means right wins, 0 is tie. The CLI requires multiple seeds and
ten profiles from each of the five v2 archetypes, per seed.

[fixture]: https://github.com/yesdopepe/karera/tree/aecbf0c9c0dbf214ef6fa148633fb1f6dc131c70/evaluation/q1
