# Q1: Synthetic preference fixture (v2)

This starts [issue #7](https://github.com/yesdopepe/karera/issues/7). It contains 50 invented preference profiles, no applicant/CV data, and no job listings. This is a reproducible input fixture, not a benchmark run or evidence about real users.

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

## Next for issue #7

1. Freeze a real, licensed job snapshot and encode the five features with documented missing-value rules. Separate geographic eligibility from remote/hybrid/on-site arrangement; a remote label alone does not establish where someone can work.
2. Build the preference oracle and fixed held-out pairs. Pin tie handling, random seeds, and robustness/noise scenarios before comparing policies.
3. Compare static/CV, fixed-form, LLM selection, and expected-information-gain policies on the same profiles, held-out pairs, seeds, inputs and question budget. When comparing question choosers, hold candidate construction and updates constant.
4. Record rounds 1–10, paired profile-level accuracy and learning-curve area; estimate uncertainty across profiles and emit JSON/CSV and a figure.
