# Does the assistant do what people ask?

This check sends 84 requests to the real model through the real chat code: 55 in English and 29 in Turkish. They include typing errors, vague wishes, tasks with several steps, requests for things Karera cannot do, and 9 attempts to misuse the assistant.

```sh
node --env-file=apps/web/.env evaluation/agent/run.mjs
```

The command needs `KARERA_ASSISTANT_TOGETHER_API_KEY`. It starts its own empty PostgreSQL and removes it afterwards. A full run costs about US$0.28 and takes about five minutes. Add `--model=<name at Together>` to try another model, or names of cases to run only those and print the replies. `--fresh` runs only the 24 newest requests, `--repeat=2` runs each one twice, and `--out=<file>` keeps `results.json` as it is.

## Result on 24 December 2026

| | GLM-5.3-Flash (default) |
|---|---|
| Passed the automatic checks | 84 of 84 |
| Right tools, and they worked | 84 of 84 |
| First visible progress | 0.6 s median, 0.8 s for the slowest tenth |
| Whole answer | 1.9 s median, 5.2 s for the slowest tenth |
| Replies with a wrong or misleading sentence, found by reading | 6 of 79 |

The replies are in [results.json](results.json). Five of the 84 turns end with a review on screen and no text.

**The automatic checks are not enough.** All six replies below passed them:

| Case | What is wrong | Now |
|---|---|---|
| `seen-pay-tr` | Says that a salary was saved. Karera has no preference for pay. | Fixed after this run |
| `seen-interview` | Tells the person to reply to an email from a company that never wrote. | Open |
| `seen-linkedin`, `fresh-address` | Say that Karera has no record of Deniz, who is a stored contact. The model did not look. | Open |
| `en-no-site` | Lists a company as researched. There is only a campaign for it. | Open |
| `tr-search` | Shows one job "at mid level". The person did not ask for a level, and there are two jobs. | Open |

### Before and after the review

A reviewer wrote 24 new requests before changing the assistant, and ran each one twice before and twice after the changes. One reader judged both files the same way.

| | Before | After |
|---|---|---|
| Passed the automatic checks | 46 of 48 | 48 of 48 |
| Replies with a wrong or misleading sentence | 14 of 46 | 8 of 48 |

The files are [unseen-before.json](unseen-before.json) and [unseen-after.json](unseen-after.json). Three of the last 8 say that a salary was saved. After that was fixed, the two salary requests ran three times each, and all six replies said that it was not saved.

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
- The assistant said "saved" or "sent" without a tool, or promised a reminder. Code now compares such sentences with the tools that ran, asks for a new answer once, and removes what is still wrong.
- A question about replies was answered with "nobody replied" after a tool listed only sent emails. The tool now always reports replies.
- A wish for pay was stored as "the work mode does not matter". It is no longer stored, and the assistant says so.
- The search for contacts failed when no search service was set up, although people were already known.

## Limits

- The jobs, people and companies are invented (`world.mts`). The model is real. Forms, company sites, Gmail and the question service are stand-ins (`outside.mts`), so the times do not include slow websites.
- In `results.json` each request ran once. The model can answer differently next time.
- `results.json` was made before the salary fix and before facts from the CV were merged. Only the salary requests and one preference request ran again after that.
- The code check finds only clear claims about actions, promises, lengths of time and pronouns. It does not notice the open cases above.
- The requests, the checks and the reading are the work of AI agents. The reviewer knew the 24 new requests while changing the assistant, so they are not a blind test. A person who speaks both languages should read the replies.
