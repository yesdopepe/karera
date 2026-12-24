# Job store

Karera keeps its own copy of public job boards on Greenhouse and Lever. The list a person sees at `/account/jobs` comes from this store, not from a live request. How the page works is described in [Find a job](FIND_JOB_LEADS.md).

## Reading the boards

The starting set of 70 boards is in [`server/jobs/boards.ts`](../apps/web/server/jobs/boards.ts). It covers companies in Türkiye, across Europe and remote employers. Anyone signed in can add another board from its link; it is then shared by everyone on that installation.

The worker reads every enabled board every six hours (`jobs.ingest`), and when it starts if the last reading is older than that. Set `KARERA_JOBS_ON_START=0` to wait for the schedule. To read them now, with `DATABASE_URL` set and migrations applied:

```sh
pnpm --filter @karera/web jobs:ingest
```

Only the public job APIs are used, with no key. Requests go through the shared safe fetch, with fixed hosts, a time limit and a size limit.

- A job is identified by its board and the employer's job number. Reading the same board again changes nothing if the postings are the same.
- A change to the title, text, place or link makes a new row in `job_versions`. Earlier versions stay.
- A job that leaves a board that was read completely is closed. It opens again if it comes back.
- One failing board never stops the others. A board that fails keeps its jobs open. If a board is gone in three checks in a row, its jobs are closed.
- Posting text is stored as plain text and treated as data. It is never an instruction to a model.

## Reading facts from a posting

`jobs.enrich` reads six facts from each posting with the model in `KARERA_LLM_MODEL`: work mode, kind of work, level, market, type of organisation and language. Every fact needs a quote that is really in the posting. If the quote is not there, the fact is dropped and shown as not stated.

Each version is read once. Saved jobs and jobs close to somebody's approved profile go first, then the newest. `KARERA_JOB_EXTRACTION_DAILY_LIMIT` (300 by default) caps how many postings are read in 24 hours, so a new installation needs several days, or a higher cap, to read a full store. Until then the page says how many jobs have not been read.

The result on 25 hand-labelled postings is in [evaluation/extraction](../evaluation/extraction/README.md).

## Closeness to a profile

The worker computes embeddings on its own processor with multilingual E5 small. The first run downloads the model to `KARERA_MODEL_DIR` (`.karera-models` in the web app folder by default), so that folder must be writable. In a container, put it on a volume. Profile text never leaves the server for this step.

`jobs.match` compares an approved profile with every open job and stores the result.

## Frozen corpus for evaluation

The Q1 evaluation uses a frozen export and does not read the store:

```sh
pnpm --filter @karera/web jobs:ingest --snapshot ../../evaluation/q1/public-job-corpus.v2.json --sample-per-board 8
```

The path must not exist yet. The sample takes each board's lowest SHA-256 of `q1-public-jobs-v1:` plus the job's stable ID. A new export sees different postings, so keep the committed one for evaluation.

### December 9 audit

The [v1 frozen corpus](../evaluation/q1/public-job-corpus.v1.json) holds 24 postings sampled from 259 observed: 232 GitLab, 19 Midas, and 8 Commencis. All sources reported success and no rows were rejected in this capture. The export contains public posting metadata and fingerprints, not company descriptions or inferred gold relevance labels. Use it as an input for independent Q1 labeling, not as Q1 test results.

Compared each sampled title, posted location, source/board, external ID, and canonical URL to a separately fetched official feed. All 24 matched after URL tracking removal and whitespace normalization; three GitLab titles had whitespace-only differences. This verifies captured extraction, not job availability, employment eligibility, or role fit. In particular, **Commencis Cloud Camp 2027** is a training program listing and **Join Midas - Talent & Culture** should not be assumed to be an engineering vacancy. Don't label either automatically based on its presence in a public job feed.

Manifest SHA-256 (compact JSON excluding its own `manifestSha256` property): `d22b4c862e6ae79be38e96a4ea2b094a6ad65d2f77cc0557aa31652b2057d3ab`.
