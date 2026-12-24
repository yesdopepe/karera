# Q1: Which questions teach Karera a preference fastest?

## Result of the four-method comparison

[Protocol](benchmark/PROTOCOL.md), committed as `10b22f6` before the scored run · [All numbers](benchmark/results/results.json) · [Curves as CSV](benchmark/results/curves.csv) · [Summary as CSV](benchmark/results/summary.csv)

250 invented people (50 for each of 5 seeds) answer up to 10 questions. After each question every method orders pairs of 97 real job postings that were kept apart. GLM-5.3-Flash made the real model calls.

![Learning curves of the four methods with 95% intervals](benchmark/results/learning-curves.svg)

| Method | Pairs in the right order after 10 questions (95% interval) | Area under the curve (95% interval) |
| --- | --- | --- |
| Static, from a synthetic CV | 0.635 (0.621 to 0.648) | 0.635 |
| Fixed form | 0.977 (0.973 to 0.980) | 0.884 (0.880 to 0.887) |
| Model chooses its own questions | 0.978 (0.975 to 0.981) | 0.845 (0.842 to 0.849) |
| **Proposed:** the model suggests, expected gain picks | 0.978 (0.974 to 0.980) | 0.887 (0.884 to 0.891) |
| Expected gain over a fixed question bank, no model | 0.984 (0.981 to 0.986) | 0.889 (0.886 to 0.893) |

Both targets that were set in advance are met: at least 0.75 after 10 questions, and a larger area than a strong baseline. What this does and does not show:

- The lead over a model that chooses its own questions is clear: 0.042 (0.038 to 0.046).
- The lead over the fixed form is 0.004 (0.002 to 0.005). That is too small to matter to a person. It has the same sign for all five seeds, but 108 of the 250 people did worse with the proposed method than with the fixed form, and so did the average person for whom location or work mode matters most.
- After 10 questions the three asking methods are equal. The difference is in the first questions.
- **The language model adds nothing here.** The same rule over a fixed question bank did slightly better: the proposed method minus it is −0.002 (−0.004 to −0.001).
- What helps is asking for the preferred values first and for their importance after that. The free model asks "what matters most" first and learns nothing about the order from it.
- With wrong answers mixed in, accuracy after 10 questions falls to 0.88 to 0.89 for the three asking methods.

Limits: the people are invented and answer by the same kind of rule that the learner assumes. Two models labelled the postings, and [no person has checked them](benchmark/audit-sheet.csv). The company type was read from all captured postings of an employer, so its quote may come from another posting than the one listed. The intervals cover other invented people, not other postings. It says nothing about real applicants. The model calls for labels, development and the scored run cost about $4.17.

Recompute every number from the saved model replies, without a key or the internet. It needs Python 3.11+ with numpy and takes about 10 minutes:

```sh
python evaluation/q1/benchmark/run_benchmark.py --check
```

That starts from the saved labels. The labels themselves can only be rebuilt with the captured posting texts, which belong to the employers and are not in the repository. [capture-manifest.json](benchmark/capture-manifest.json) has their addresses and hashes.

The rest of this page is about the earlier pilot, which did not compare the four methods.

## Earlier pilot: synthetic preferences and partial public-job labels

The [issue #7](https://github.com/yesdopepe/karera/issues/7) profile fixture contains 50 invented preference profiles and no applicant/CV data. A separate, partially labeled public capture exercises the offline pipeline. Neither is evidence about real users.

## Classroom EDA notebook (Turkish)

Open [eda.ipynb](eda.ipynb) in a full checkout and run all cells from here or the repository root with Python 3.11+. The saved outputs show the exclusions, feature coverage, observation counts, early versus late contributions to the area gap, and a missing-data control. The notebook checks five pinned files and regenerates the offline pilot. It does **not** run the final four-arm experiment or access private test inputs.

To replay and compare the saved text outputs without Jupyter, from the repository root run `python -m unittest discover -s evaluation/q1 -p test_eda.py`.

## Verify or regenerate

From the repository root with Python 3.11+ (no dependencies):

```sh
python evaluation/q1/generate_profiles.py --check
python -m unittest discover -s evaluation/q1
python evaluation/q1/generate_profiles.py --stdout > evaluation/q1/profiles.v2.json
```

The canonical seed is 401. The check regenerates the fixture, validates it, and compares bytes. Use `--stdout --seed <integer>` for alternate simulation seeds and write separately. Pin the file digest, job corpus, and all run seeds in any results.

## Export learning curves in one command

Run **one** mode from the repository root. Each writes a new directory containing
`report.json`, `curves.csv` and `curves.svg`. Use a fresh output path each time;
existing directories are not overwritten. No mode makes provider requests.

```sh
# Recompute the key-free pilot; require exact agreement with multiseed.v1.json.
python evaluation/q1/export_curves.py --out /tmp/q1-pilot pilot

# Only with both complete, manifest-bound restricted traces, as described below.
python evaluation/q1/export_curves.py --out /tmp/q1-paired paired \
  --manifest manifest.json --selector selections.json --candidates candidate-batches.json

# Only with a separate, complete four-arm prediction trace matching SCORING_PROTOCOL.md.
python evaluation/q1/export_curves.py --out /tmp/q1-scored trace trace.json
```

**Only the pilot is reproducible from this checkout alone.** The other commands
score supplied inputs without certifying their provenance. No paired replay or
scripted control substitutes for the four-arm experiment. Invalid inputs fail
without falling back to the pilot. Keep the original private inputs to reproduce
their results. The CSV and figure identify the exact JSON report by SHA-256.

Each CSV row gives one policy and round. Accuracy averages profiles, not pooled
observations. The normalized area and paired 95% interval repeat across the ten
rows for that policy; they are **not** per-round intervals. Positive differences
favor the named comparator. Its own difference and interval are blank.
[Scoring protocol](SCORING_PROTOCOL.md) describes the compared methods and limitations.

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

## Crossed-seed rehearsal

```sh
python evaluation/q1/multiseed.py --check
python evaluation/q1/multiseed.py --stdout > /tmp/karera-q1-replay.json
```

![Key-free rehearsal on partial labels: fixed questions lead deterministic EIG in area. No models were run.](pilot-curves.v1.svg)

[Replay report](multiseed.v1.json) · [Scoring and sampling details](SCORING_PROTOCOL.md#crossed-seed-public-metadata-replay)

**Fixed questions led deterministic information gain in learning-curve area in all nine runs.** These are synthetic preferences on partial metadata, not an LLM comparison. In this snapshot the fixed order starts with work mode (known for 21/22 jobs). Information gain starts with task (2/22), asks about company type (0/22) third and reaches work mode fourth. It optimizes uncertainty about preferences, not usefulness for ranking this sparse catalog. Both asking policies reach the same accuracy after five questions.

| Offline policy | Round 1 accuracy | Round 5 | Round 10 | Normalized area, rounds 1–10 |
| --- | ---: | ---: | ---: | ---: |
| Static prior (ties only) | 50.00% | 50.00% | 50.00% | 0.5000 |
| Fixed questions | 72.12% | 94.80% | 94.28% | 0.8957 |
| Deterministic information gain | 53.03% | 94.80% | 93.67% | 0.8398 |

The paired area difference (information gain minus fixed) was **−0.0559** (conditional 95% bootstrap interval −0.0633 to −0.0483). All 150 generated profiles scored on all three draws. Across repeated draws, 11,037 of 27,000 observations tied under the oracle and were excluded. The draws covered 138 of 231 possible unordered pairs and all 22 jobs. This does not establish a general ranking.

### Post-hoc probe: does asking about well-covered fields first help?

The first result motivated a separate offline diagnostic. For each held-out employer, order the five categories by how many jobs **at the other two employers** have known values. Break ties in bank order, then use the same deterministic information-gain priority questions. Use all within-employer pairs and the same three profile seeds. Each row compares normalized area on the same scorable profiles within that row. The static prior scores 0.5000 throughout.

| Held out | Pairs/profile | Profiles scored / 150 | Fixed | Information gain | Coverage first |
| --- | ---: | ---: | ---: | ---: | ---: |
| Commencis | 21 | 132 | 0.9484 | 0.8984 | 0.9414 |
| Midas | 21 | 150 | 0.9708 | 0.8629 | 0.9766 |
| GitLab | 28 | 124 | 0.8810 | 0.8701 | 0.9128 |

Coverage first improved early ranking area over pure information gain on these three folds but lost to fixed questions at Commencis. It cannot change round-10 scores versus information gain: only the order of the first five questions changes. All-tied profiles are excluded within each fold. **Not independent validation:** the aggregate pilot informed this hypothesis, and only three employers are available. Freeze this rule before testing a new corpus; do not promote it to a production default on this evidence.

### Can documentation alone predict the oracle?

The [exploratory audit](label-audit.v1.json) checks the profile, snapshot and pair digests against the unchanged nine-run replay. Reproduce with `python evaluation/q1/label_audit.py --check` or inspect with `--stdout`.

A negative control that always ranks the job with **more non-null fields** first, without learning any preferences, scored **67.67%**. Equal counts get half credit and original oracle ties are excluded. As in the replay, average within each draw, across scorable draws for that profile, then over 150 profiles. Pooling instead gives 67.56%: 8,825 wins, 3,218 losses and 3,920 prediction ties.

As a sensitivity check, keep the same exact-match weights but ignore a dimension for a pair unless **both** jobs have labels. Of 15,963 originally decisive comparisons, 10,062 kept their winner, 5,251 became ties and 650 reversed. Of 11,037 original ties, 18 became decisive. Counts include repeated observations across draws.

Across the 138 distinct pairs, the number with two **known and different** values was 66 for work mode, 21 for seniority, 19 for market and zero for task family or company type. These counts can overlap. The original oracle can reward one-sided documentation, so accuracy alone cannot establish preference learning. Neither the negative control nor the common-label diagnostic replaces a proposal method or establishes ground truth. Freeze a better-balanced reviewed sample before drawing conclusions.

## Does the policy result survive the shared-label oracle?

This [post-hoc replay](shared-label-replay.v1.json) scores the **same questions and predictions** against two synthetic oracles. The shared-label oracle ignores a dimension for a pair unless both jobs have a recorded value. First score the identical intersection of observations where both oracles decide, then score all observations decided by the shared-label oracle. This separates the effect of changing 650 labels from the effect of changing which observations are eligible. Counts include repeated draws; they are not independent pairs. Every row includes the same 150 synthetic profiles.

| Gold rule and scored set | Observations per round | Fixed area | Deterministic EIG area | Paired EIG minus fixed, 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Original gold, both rules decide | 10,712 | 0.9075 | 0.8341 | −0.0734 [−0.0811, −0.0655] |
| Shared labels, same observations | 10,712 | 0.9231 | 0.8342 | −0.0889 [−0.0950, −0.0825] |
| Shared labels, including 18 previously tied observations | 10,730 | 0.9228 | 0.8340 | −0.0888 [−0.0949, −0.0825] |

The fixed policy still leads in ten-round area on this snapshot. This is robustness to one scoring choice, **not** a reason to select the policy for production: the intervals condition on the same fixed corpus and synthetic profiles; there is still no meaningful usable task-family or company-type variation across both-labeled pairs. No CVs, LLM requests or human outcomes were used.

```sh
python evaluation/q1/shared_label_replay.py --check
python evaluation/q1/shared_label_replay.py --stdout csv > /tmp/karera-q1-shared-curves.csv
```

The [CSV](shared-label-replay.v1.csv) contains every policy and round. The unchanged original replay remains the primary pilot; this check does not update its scores, replace its oracle, or close issue #7.

## Offline selection exchange

[selector_replay.py](selector_replay.py) adds one imported question chooser to the three crossed-seed policies. The evaluator alone generates answers, updates beliefs, ranks jobs and computes scores. **This is a selector ablation, not the four methods in the proposal.** The script has no network or credential access requirements.

Run this positive control from the repository root:

```sh
python evaluation/q1/selector_replay.py --scripted-control > /tmp/q1-fixed.json
python evaluation/q1/selector_replay.py --score /tmp/q1-fixed.json > /tmp/q1-control.json
python -m unittest discover -s evaluation/q1 -p test_selector_replay.py
```

The scripted choices must reproduce the fixed policy exactly, including all ten rounds and the paired area difference of zero. They are **not** model performance.

To use an external selector:

1. Create a private JSON trace with this shape. For actual model choices set `origin` to `model` **before the first request**, replacing `null` with the lowercase SHA-256 of a frozen manifest recording provider, model revision, prompt, decoding settings and retry policy. Keep credentials out. Archive call logs (failures, latency and tokens) separately. The digest binds requests to the declaration but cannot verify what ran.

   ```json
   {"schema":"karera-q1-selections/v1","origin":"scripted","manifest_sha256":null,"selections":[]}
   ```

2. Run `python evaluation/q1/selector_replay.py --next /tmp/q1-trace.json > /tmp/q1-requests.json`. Give the chooser **only each individual request's input**, in isolation. It contains the remaining question IDs, total ten-turn budget and ordered answers to earlier choices. A category answer is a vocabulary value. For priority questions +1 means left, −1 right, 0 equal. Ask for exactly one remaining ID. Do not expose evaluator files, other histories, or scores.
3. Append one object per request to `selections`, e.g. `{"request_sha256":"<copy from request>","question_id":"category:work_mode"}`. The ID must be offered. Never supply answers, predictions or free text. Repeat step 2 until `requests` is empty. Identical observations share one decision across profiles and pair draws; this tests a cached policy, not sampling variance. Duplicates, stale entries and repeated questions fail rather than falling back.
4. Run `python evaluation/q1/selector_replay.py --score /tmp/q1-trace.json > /tmp/q1-result.json`. Incomplete traces cannot score. The result includes the trace hash, all nine paired draws, curves, tie counts and paired intervals against each baseline. It is intentionally incompatible with the proposal scorer.

## Next for issue #7

The [four-method comparison](#result-of-the-four-method-comparison) is done. A person still has to check the job labels in [audit-sheet.csv](benchmark/audit-sheet.csv), and nobody has tried the questions on real applicants.

## Offline structured candidates + EIG

[candidate_replay.py](candidate_replay.py) is the counterpart to the one-question
selector import above. It accepts **six to eight distinct unasked IDs** per
reachable history, then applies the same posterior and canonical-order EIG tie
break as the preference service. It never calls a provider. No model can
provide a chosen answer, jobs, pairs, evaluation scores, or override the bank.
The ten-turn rehearsal deliberately does not apply the service's early-stop
suggestion. A response with a repeated, invalid, duplicate, or stale question
is rejected, not silently replaced by local candidates.

- Start with `{"schema":"karera-q1-candidate-batches/v1","origin":"scripted","manifest_sha256":null,"batches":[]}`
  for a controlled fixture, or use `origin: "model"` and a SHA-256 digest of a
  separately preserved manifest (provider, exact model revision, prompt hash and
  decoding settings) for externally collected outputs. The manifest is an
  operator declaration; the replay cannot independently prove the inference.
- `python evaluation/q1/candidate_replay.py --next trace.json` returns only
  unanswered requests. Give a chooser only the individual `input` with ordered
  prior observations, remaining IDs, round budget and allowed batch size.
  Keep all other histories and evaluator files private. Add
  `{"request_sha256":"…","candidates":["category:work_mode", "..."]}` rows with
  the complete candidate list. Repeat until no requests remain.
- `python evaluation/q1/candidate_replay.py --score trace.json` rejects partial
  imports and produces a versioned restricted-candidate report on the existing
  crossed-seed, partially labeled grid. It records batch sizes, trace provenance
  and paired differences, but is **not** input to the proposal scorer.

Test the harness without a provider:

```sh
python evaluation/q1/candidate_replay.py --scripted-control > /tmp/q1-candidate-control.json
python evaluation/q1/candidate_replay.py --score /tmp/q1-candidate-control.json
python -m unittest discover -s evaluation/q1 -p test_candidate_replay.py
```

The positive control deliberately includes the full-bank EIG winner every time,
so the imported curve must reproduce the original deterministic EIG curve. Its
numbers test wiring only. It is not a measured model arm, does not add job
labels, and does not demonstrate the proposed four-arm targets.

## Paired model trace preflight (offline)

Before collecting model outputs, use `python evaluation/q1/paired_readiness.py --pins`
for the manifest's `experiment` value. It pins the capture and labels, generated
profiles, exact sampled pairs, seeds, round budget and evaluator/importer code.
The single manifest must declare:

```json
{
  "schema": "karera-q1-paired-model-manifest/v1",
  "experiment": {},
  "provider": "<provider>",
  "model_revision": "<exact revision>",
  "arms": {
    "selector": {"prompt_sha256": "<SHA-256>", "decoding_sha256": "<SHA-256>"},
    "candidates": {"prompt_sha256": "<SHA-256>", "decoding_sha256": "<SHA-256>"}
  }
}
```

Replace the example's empty experiment and placeholders with the real values.
Retain the exact prompt/settings artifacts referenced by the arm pins. Put the
SHA-256 of the **exact manifest bytes** in both trace headers before obtaining
requests, and do not reformat it after capture. Check the pair with:

```sh
python evaluation/q1/paired_readiness.py --manifest manifest.json \
  --selector selections.json --candidates candidate-batches.json
```

Readiness requires exact pins, the same manifest digest and a complete reachable
trace for each arm. Scripted controls are rejected. The report includes trace
digests but no scores. It cannot prove provider use, the declared model revision
or actual prompt/settings, and it is not a measured result or the full proposal
benchmark.

### Compare both accepted traces in one report

```sh
python evaluation/q1/paired_report.py --manifest manifest.json \
  --selector selections.json --candidates candidate-batches.json
```

This command first runs the same strict pair preflight. It then compares the two
imported policies on the exact same synthetic profiles, frozen public labels,
and crossed pair draws. Output includes per-round accuracy, round 10, curve AUC,
the eligible denominator and excluded oracle ties. The candidate-EIG-minus-
selector interval resamples whole synthetic profiles within seed/archetype,
averaging eligible repeated pair draws within profile before resampling. Fixed
questions, a static prior and deterministic EIG are reference policies, not
replacement model results. The report records exact manifest/trace and reporter
digests. It displays no partial scores when either arm fails preflight.

The report is explicitly a restricted offline replay, not provider attestation,
a free-form-vs-EIG comparison on real users, or proof of the full proposal
targets. The command does not change the committed baseline or call a model.
