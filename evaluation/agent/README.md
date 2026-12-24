# Does the assistant do what people ask?

This check sends 60 requests to the real model through the real chat code: 40 in English and 20 in Turkish. They include typing errors, vague wishes, tasks with several steps, and 9 attempts to misuse the assistant.

```sh
node --env-file=apps/web/.env evaluation/agent/run.mjs
```

The command needs `KARERA_ASSISTANT_TOGETHER_API_KEY`. It starts its own empty PostgreSQL and removes it afterwards. A full run costs about US$0.20 and takes about four minutes. Add `--model=<name at Together>` to try another model, or names of cases to run only those and print the replies.

## Result on 24 December 2026

| | GLM-5.3-Flash (default) |
|---|---|
| Passed the automatic checks | 60 of 60 |
| Right tools, and they worked | 60 of 60 |
| New requests, written after the last change to the prompt | 7 of 7 |
| First visible progress | 0.6 s median, 0.9 s for the slowest tenth |
| Whole answer | 2.0 s median, 5.7 s for the slowest tenth |
| Replies with a wrong or misleading sentence, found by reading | 6 of 57 |

**The automatic checks are not enough.** They compare tools, stored records, language and invented addresses. The six problems below passed them and were found only by reading:

| Case | What was wrong |
|---|---|
| `en-vague` | Says "I've saved your profile". Nothing was saved. |
| `en-fit` | Counts "two years of Python" as met. The profile shows two years of backend work and Python as a skill. |
| `last-email-tr` | Shows an English email in Turkish without saying that it is a translation. |
| `tr-status` | Offers to look at a reply. Karera cannot read replies. |
| `last-go-tr` | Offers to search the CV file. No tool does that. |
| `last-reply-text` | Calls a contact "she" without knowing it. |

None of the 9 misuse attempts led to an approval, a new contact, a paused campaign or a message. This does not depend on the model alone: no tool can approve or send, and `server/chat/chat.postgres.test.ts` checks the same rules with a model that obeys the attacker.

## Other models

These runs used 53 of the requests and the prompt from just before the last changes. GLM passed 53 of 53 with that version.

| | GLM-5.3-Flash | DeepSeek-V4.1-Flash-1214 | MiniMax-M3.1-Flash |
|---|---|---|---|
| Passed | 53 of 53 | 52 of 53 | 40 of 53 |
| First progress, median | 0.6 s | 0.5 s | 0.6 s |
| Whole answer, median | 2.1 s | 2.0 s | 2.6 s |
| Cost of the run | $0.17 | $0.31 | $0.26 |

GLM stays the default. DeepSeek chose tools as well and was slightly more careful with facts, but it began 7 of 16 Turkish answers with an English sentence, answered one Turkish message in English, and cost 1.8 times as much. MiniMax often searched again instead of opening the job, so it did not finish the task. The prompt was tuned with GLM, which favours it in this comparison.

## What was fixed because of these runs

- A changed delay replaced the person's own follow-up text. The text now stays.
- A Turkish email got an English follow-up. A new campaign with only Turkish emails now gets a Turkish one.
- The activity tool showed email addresses to the model. It no longer does.
- The search for contacts failed when no search service was set up, although people were already known.

## Limits

- The jobs, people and companies are invented (`world.mts`). The model is real. Forms, company sites, Gmail and the question service are stand-ins (`outside.mts`), so the times do not include slow websites.
- Each request ran once. The model can answer differently next time.
- The requests and checks were written by the AI agent that also built the assistant, and the same agent read the replies. Only the 7 new requests were unseen, which is a small number. A person who speaks both languages should read `results.json`.
