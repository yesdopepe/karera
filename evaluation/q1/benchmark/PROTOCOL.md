# Q1 benchmark protocol, version 2

Fixed and committed before any policy was scored on the test part of the pool or on seeds 5101 to 5105.
Changes after that commit are listed at the end with a reason.

## Question

With the same number of questions, does the proposed method order job pairs correctly sooner than a fixed form and
than a language model choosing its own questions?

## Data

- **Pool.** [pool.json](pool.json): 200 real postings from 54 employers, captured from public Greenhouse and Lever job APIs.
  SHA-256 `bddbab60f7771318544b091174a740c60438ac2f63619f2b219b49556cc91c70`. Every value of every dimension occurs in both parts.
- **Labels.** Two models labelled each posting from its own text. A label counts only when both agree and both quotes are
  found word for word in the text. **No person has checked them.** [audit-sheet.csv](audit-sheet.csv) is an empty form for that.
  Wrong labels do not favour a method: the hidden preferences and every method read the same labels.
- **Split.** Whole employers go to `development` (103 postings) or `test` (97). Policies see only counts and pairs from
  `development`. Scores use only pairs from `test`.
- **People.** 50 invented profiles per seed from the existing [generator](../generate_profiles.py). Final seeds: 5101, 5102,
  5103, 5104, 5105, so 250 people. Development used 401, 402 and 403, and those people are not scored again.
- **Hidden order.** A posting scores the sum of a person's weights over dimensions where it has their preferred value. A
  dimension counts for a pair only when both postings state it. This removes the reward for well-documented postings that
  the earlier pilot had.
- **Held-out pairs.** 300 pairs per seed, drawn without replacement from the 4,656 test pairs. The same pairs for every
  person and method of that seed.

## Methods

All asking methods share the question types, the answers, the Bayesian model and the ranking rule. Only the choice of the
next question differs. Each has 10 turns.

| Name | Method |
| --- | --- |
| `static_cv` | (a) Shared facts between a synthetic CV and the posting. Asks nothing. The CV fact equals the hidden preference with probability 0.7. |
| `fixed_form` | (b) The five plain preferences, then "what matters most", then four importance pairs. The strongest of three fixed forms on development data. |
| `freeform_llm` | (c) GLM-5.3-Flash picks one question each turn. |
| `eig_llm` | (d) **Proposed.** GLM-5.3-Flash proposes 6 to 8 structured questions. The Bayesian model asks the one with the highest expected gain in correctly ordered `development` pairs. |

Also reported, not part of the success test:

| Name | Why |
| --- | --- |
| `eig_llm_parameters` | (d) as the proposal words it: gain in bits about the preference parameters. It lost to the ranking gain on development data. |
| `eig_bank` | The same ranking gain over all 31 plain and importance questions, without a language model. Shows what the model adds. |
| `fixed_product_form` | The order used in the earlier pilot. |

Question types: preferred value of one dimension, most important of 2 to 5 dimensions, and a choice between two short job
descriptions. The simulated person answers from the hidden weights. A model reply that is malformed or repeats a question is
dropped. If nothing usable is left the model gets one more attempt, and then the turn is wasted. There is no silent
replacement from the question bank. Model settings: temperature 0, low reasoning effort, the run seed sent as `seed`.

The Bayesian model: uniform prior over preferred values, uniform Dirichlet prior over weights (256 draws), logistic choices
with precision 8, 5% slip rate on plain preferences. Results on development data barely moved between precision 8 and 40 or
slip 2% and 10%.

**Deviation from the proposal.** The CV score was meant to use multilingual E5 embeddings. No embedding model was reachable
with the project's key, so `static_cv` reads the CV facts directly.

## Measures

- **Pairwise accuracy** after each round: share of decided pairs ordered correctly. A tied prediction counts one half. Pairs
  that are tied for the person are left out and counted.
- **Area under the curve:** trapezoid rule over rounds 1 to 10, divided by 9.
- **Intervals:** 10,000 bootstrap samples of whole people within seed and preference group, percentile method, seed 20261224.
  Differences are paired by person. The intervals cover new invented people, not new postings or real users.

## What counts as success

1. **Accuracy:** mean round-10 accuracy of `eig_llm` is at least 0.75, and so is the lower end of its 95% interval.
2. **Learning speed:** the area of `eig_llm` is above `fixed_form` or above `freeform_llm`, with a 97.5% interval for the
   paired difference that excludes zero (two comparisons, Bonferroni).

Q1 is met only when both hold. The two comparisons are always reported separately. The stronger hypothesis in the proposal,
that the method beats **both**, is reported as supported only if both intervals exclude zero.

Expected from development data (50 people): `eig_llm` clearly above `freeform_llm`, and about level with `fixed_form`.
Knowing the true order of importance in advance would raise the area by only about 0.01 over the fixed form, so there is
little room above it.

## Sensitivity checks

- **Noisy answers:** 10% of answers replaced by another option, seeds 5101 and 5102, all four methods.
- **Flat weights:** same order of importance but weights 280, 240, 200, 160 and 120, seeds 5101 and 5102, all four methods.

## Rules

- One scored run. Nothing is tuned afterwards. If a defect forces a rerun, both results stay in the repository.
- All model responses are cached with the request hash, prompt hash and model name. `python run_benchmark.py --check`
  repeats the whole analysis offline.
- Model spend limit for the project: $5.

## Changes after the freeze

None.
