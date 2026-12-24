# Q2 on the real product path

This runs Karera's own research and draft code (`apps/web/server/research`) for 12 companies and roles, with their public pages and the real model. Each case reads at most 8 pages, lists facts with quotes, ranks who to write to, and writes one short English email. Nothing is sent. The job seeker and the recipient are invented.

The companies and roles come from [public-cases](../public-cases). Two of those were abstention controls for supplied evidence. The product reads the company's site instead, so here they are ordinary cases.

## Result of 2026-12-24

[results.json](results.json) has every statement, quote and suggestion.

| Measure | Result |
| --- | --- |
| Companies read | 12 of 12 |
| Drafts written | 12 of 12 |
| Research facts whose quote is in the saved page | 156 of 156 |
| Research facts a second model finds supported by the quote | 147 of 156, 94.2% |
| Draft sentences about the company a second model finds supported | 21 of 21 |
| The labelled careers page is among the first three contacts or the first three pages suggested | 6 of 10 |
| Facts or suggestions checked by a person | **0** |
| People who got a second first email in the [fault tests](../../campaign/README.md) | 0 of 46, in 20 of 20 cases |

**Q2 is not answered yet.** The proposal asks for people's judgement, and nobody has given any. The second model is a first look by a machine. As a control it saw each fact with a wrong quote and turned down 156 of 156.

In the 4 misses the product showed another careers page of the same company, such as `mongodb.com/company/careers` for a label of `mongodb.com/company/careers/see-jobs`. A person has to say whether that is as good. Only Canonical and Grafana Labs printed usable email addresses, so the first suggestion is nearly always a page to open and not a person.

Two product defects this found were repaired afterwards, each with a test. The run was not repeated, so the numbers above are from before the repairs:

- "Over 75% of the Fortune 100 use Elastic" was accepted for a page that says "75%". The figure check compared digits, not "over".
- Two Mozilla blog posts were listed as "Careers page", because their address contains `/careers/`.

## Add a person's judgement

In `results.json`, set `human` to `true` or `false` for a statement and `humanSuitable` for a case. Then count again. A person's answers are always reported apart from the model's.

```sh
cd apps/web && npx tsx ../../evaluation/outreach/product/rescore.mts
```

## Run it

You need a migrated local database whose name ends in `_test` or `_eval`. Both steps together cost about 5 US cents and read the public pages again, so the facts will differ.

```sh
export KARERA_EVAL_DATABASE_URL=postgresql://karera:karera@127.0.0.1:5432/karera_test
node --env-file=apps/web/.env evaluation/outreach/product/with-key.mjs run
node --env-file=apps/web/.env evaluation/outreach/product/with-key.mjs judge
```

Only the model key is passed on from the env file. With case ids after `run` it prints the result and records nothing.
