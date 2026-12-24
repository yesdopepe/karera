# Release evidence

What was run for version 1, on what, and what is still open. Whether a target of the proposal was reached is in [the requirements](REQUIREMENTS_TRACEABILITY.md).

## Automatic checks

[CI run 51497314962](https://github.com/yesdopepe/karera/actions/runs/51497314962) on commit [`7d92d5b`](https://github.com/yesdopepe/karera/commit/7d92d5bb78a66b0427a75d63b599061c71fa4216), 24 December 2026. All seven jobs passed.

| Check | Result |
|---|---|
| Unit tests of the web app | 675 passed. 203 that need a database were skipped here |
| Database tests, PostgreSQL 17 | 207 passed |
| Browser tests of the whole product | 20 passed |
| Preference service, evaluation tools on Linux and Windows, lint, types | Passed |
| Secret scan of the files and the whole Git history | Passed. It looks for known patterns only |

The same commit also passed [Docker Compose](https://github.com/yesdopepe/karera/actions/runs/51497318770) (the workflow "Container stack") and [every main screen](https://github.com/yesdopepe/karera/actions/runs/51497318797) on phone and desktop, light and dark, with checks for layout, console errors and accessibility.

INTEGRATOR: replace the run above with the run of the final commit.

## Measurements

| What | Result | Data |
|---|---|---|
| Q1 preference questions | Area 0.887 for the proposed method, 0.884 for the fixed form, 0.889 without a language model. Accuracy after 10 questions 0.978 | [results](../evaluation/q1/benchmark/results/results.json) |
| Q2 research and drafts | A second model supports 147 of 156 facts. A person checked none | [results](../evaluation/outreach/product/results.json) |
| Q3 forms, first run | 193 of 215 required fields handled correctly. 99 of 121 answerable ones filled | [results](../evaluation/q3/product/results.json) |
| Q3 forms, same forms after fixes | 209 of 215, and 115 of 121. Not independent | [results](../evaluation/q3/product/results-after-fixes.json) |
| Campaign faults and stopping | 20 of 20 cases. Longest time from a reply to the stop: 59 seconds | [results](../evaluation/campaign/results.json) |
| Facts read from postings | 148 of 150, labels by the coding agent | [method and results](../evaluation/extraction/README.md) |
| Chat with the real model | 84 of 84 automatic checks. 6 of 79 replies had a wrong or misleading sentence | [method and results](../evaluation/agent/README.md) |

## Still open

| What | State |
|---|---|
| Email through a real Gmail account | Done once, 24 December 2026, between two inboxes of the project owner. The approved email left at 06:44:28 and arrived in the main inbox. A reply came at 06:46:11, and the waiting follow-up was cancelled at 06:46:29. A returned email was not tried with real Gmail, only with the local stand-in |
| Load on the production build | 8 people at the same time, 5,000 jobs, 488 requests, none failed. 95% of the requests were faster than: job search 260 ms, Jobs page 291 ms, Campaigns page 129 ms, preference answer 302 ms. All seven routes stayed inside [their limits](../evaluation/load/product-budget.json). Windows computer with 16 threads, 2026-12-24, [full result](../evaluation/load/product-results.json) |
| Pictures compared in CI | INTEGRATOR: are the visual baselines committed? Without them the workflow runs only its other checks |
| Deployment | Not deployed. The app runs on one computer with `pnpm start:all`, and in containers in CI |
| Submission to a real employer | Never done. All 20 recorded real forms have a CAPTCHA |
| Review by people | Job readings, Q1 job labels, 12 Q2 cases, Q3 expected answers. None done |
| Demo video, v1.0 tag | Not done |

## Repeat the offline measurements

This needs Bash, Node, pnpm and Python with numpy, and the command `python3`. It uses no key, network or database. It takes a bit more than ten minutes, mostly for Q1.

```sh
pnpm install --frozen-lockfile
bash evaluation/release/reproduce.sh karera-evidence
```

The new folder `karera-evidence` holds the results, the commit (`checkout-revision.txt`), whether files were changed (`worktree-status.txt`), what the run covers (`SCOPE.txt`) and checksums (`SHA256SUMS`). It scores saved answers again. It does not ask the model, open employer pages or send email.

Q1 alone: `python evaluation/q1/benchmark/run_benchmark.py --check`.
