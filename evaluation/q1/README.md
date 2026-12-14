# Q1: Synthetic preferences and partial public-job labels

The [issue #7](https://github.com/yesdopepe/karera/issues/7) profile fixture contains 50 invented preference profiles and no applicant/CV data. A separate, partially labeled public capture exercises the offline pipeline. Neither is evidence about real users or a complete benchmark.

## Verify or regenerate

From the repository root with Python 3.11+ (no dependencies):

```sh
python evaluation/q1/generate_profiles.py --check
python -m unittest discover -s evaluation/q1
python evaluation/q1/generate_profiles.py --stdout > evaluation/q1/profiles.v2.json
```

The canonical seed is 401. The check regenerates the fixture, validates it, and compares bytes. Use `--stdout --seed <integer>` for alternate simulation seeds and write separately. Pin the file digest, job corpus, and all run seeds in any results.

## Design and limits

Five groups of ten prioritize work mode, task family, seniority, location market, or company type. Each profile has one preferred category per dimension and positive integer weights summing to 1000. In each archetype, category counts within any dimension differ by at most one. A separately seeded SHA-256 ordering shuffles each feature's balanced column; the generator deterministically resamples the second column in two specified pairs until it reaches the following coverage:

| Pair | Distinct combinations per ten-profile archetype | Possible combinations |
| --- | ---: | ---: |
| Work mode × location market | 9 | 9 |
| Seniority × company type | 10 | 16 |

The second row reaches the maximum ten profiles can cover, not all 16 combinations. These constraints limit two shortcuts; they do not imply statistical independence, realistic labor demand, or balance for every possible joint combination.

The [v1 fixture](https://github.com/yesdopepe/karera/blob/6e41ee038e60fbd112f59ec263a1edc279caae3b/evaluation/q1/profiles.v1.json) reused the row index across features of equal cardinality: each group showed only 3 of 9 and 4 of 16 combinations for those pairs, respectively. V2 changes category assignment but preserves the original weight draws at the same seed for comparison. At seed 401, 33 of 50 profiles still put more than half their weight on one dimension. In an additive exact-match oracle this can make a single preference dominate. Predeclare a lower-dominance sensitivity condition and report it separately. Predeclare tie handling and report ties as their own count; do not force an arbitrary winner into accuracy.

**Keep the oracle private to the evaluator.** Keep latent values, weights, held-out labels, profile IDs and archetypes out of policy inputs. The runner should expose only permitted observations and answers to questions asked. Candidate and held-out pairs must be disjoint even when order is reversed.

## Public metadata rehearsal (not final Q1)

[public-labels.v1.json](public-labels.v1.json) encodes the [Dec. 9 frozen capture](public-job-corpus.v1.json) without fetching live listings, consulting the search engine or reading any synthetic preference answers. The [capture procedure](../../docs/JOB_INGESTION.md) samples eight rows per board. Of 24 rows, 22 are retained. The excluded list records Cloud Camp (training, despite the Intern tag) and a generic Join Midas intake (no specific role in the title). Both decisions are based on the frozen metadata, not on checking current openings.

The [codebook](public_labels.py) pins the raw file SHA-256. Each non-null feature points to its own job's metadata field using a JSON Pointer fragment. Any new capture requires a new review. Labels are derived by rules, not independently certified human judgments.

| Dimension | Known / 22 | Rule or reason to abstain |
| --- | ---: | --- |
| Work mode | 21 | Explicit Lever mode (including `onsite` → `on_site`) or all listed places prefixed Remote. A city alone is not evidence of on-site work. |
| Market | 16 | All listed places in Türkiye (14) or the listed European countries (2). US, Canada, India and Australia are outside the current vocabulary. Remote does not imply worldwide eligibility. |
| Seniority | 11 | Explicit Internship Program, New Grad, Intermediate, or Senior title. No Director, Principal, Senior Staff or unspecified-level mapping. |
| Task | 2 | Only explicit Backend Engineer titles; Analytics Engineering and Data Platform do not uniquely identify a supported task family. |
| Company type | 0 | Neither brand names nor a sales department called Enterprise establish the organization category. |

```sh
python evaluation/q1/public_labels.py --check
python evaluation/q1/rehearsal.py --profiles evaluation/q1/profiles.v2.json --corpus evaluation/q1/public-labels.v1.json --pair-seed 401
```

The first command verifies byte-for-byte regeneration, schema and coverage; use `--stdout` to emit the snapshot. The second runs the existing three key-free rehearsal policies. With profile and pair seeds both 401, 1,405 of 3,000 profile-pair comparisons tie and are excluded. All 50 profiles retain at least one non-tied comparison. **No row has all five features.** Because unknowns cannot contribute oracle matches, uneven missingness can favor better-documented postings. Do not cite this pilot as policy superiority, applicant eligibility, or proof of the proposal's targets.

## Next for issue #7

1. Verify licensing and freeze a broader, independently reviewed sample covering all five dimensions, especially task families and company type. Public access alone is not a license. Keep geographic eligibility separate from work arrangement.
2. Build the preference oracle and fixed held-out pairs. Pin tie handling, random seeds, and robustness/noise scenarios before comparing policies.
3. Compare static/CV, fixed-form, LLM selection, and expected-information-gain policies on the same profiles, held-out pairs, seeds, inputs and question budget. When comparing question choosers, hold candidate construction and updates constant.
4. Record rounds 1–10, paired profile-level accuracy and learning-curve area; estimate uncertainty across profiles and emit JSON/CSV and a figure.
