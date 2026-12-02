# Q1: Synthetic preference fixture (v1)

This starts [issue #7](https://github.com/yesdopepe/karera/issues/7). It is a fixture, not a benchmark run. It contains 50 completely invented profiles, no applicant/CV data and no job listings. It does not report accuracy or demonstrate that any policy works.

## Verify or regenerate

From the repository root with Python 3.11+ (no dependencies):

```sh
python evaluation/q1/generate_profiles.py --check
python evaluation/q1/generate_profiles.py --stdout > evaluation/q1/profiles.v1.json
```

The first command compares the committed file to a fresh generation byte-for-byte and checks count, uniqueness of IDs, category coverage, priority ordering, and normalized weights. Default seed: 401. For later simulation seeds, use `--stdout --seed <integer>` and write separately; don't overwrite the canonical fixture. Version and pin the exact fixture and job corpus used for a run.

## Data model

Five groups of ten prioritize work mode, task family, seniority, location market, or company type. Each profile has a preferred category for each dimension and positive integer weights summing to 1000. Within every group, preference categories rotate through a reproducible seeded permutation. The chosen distribution is a design decision, not an estimate of real job seekers. Categories are independent; combinations are not evidence of realistic labor-market demand.

**Keep the oracle private to the evaluator.** The fixture lives in the repository for reproducibility, but policy prompts and model inputs must never include the `oracle` object, latent weights, held-out labels, or synthetic profile IDs/archetypes that can reveal those labels. The runner should expose only permitted observations and answers to earned questions. Candidate and held-out pairs must be disjoint even when their order is reversed.

## Next for issue #7

1. Freeze a real, licensed job snapshot and encode the same five features with documented missing-value rules.
2. Build the preference oracle and fixed held-out pairs. Pin tie handling, random seeds, and robustness/noise scenarios before comparing policies.
3. Implement static/CV, fixed-form, LLM selection, and expected-information-gain policies with the same information and question budget. Use the same profiles, held-out pair sets and seeds; where choosers are compared, hold candidate construction and updates constant.
4. Record rounds 1–10, paired profile-level accuracy and learning-curve area, then estimate uncertainty across profiles and emit JSON/CSV and a figure. Do not present simulation results as evidence about real users.
