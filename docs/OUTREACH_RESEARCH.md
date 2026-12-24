# Company research and drafts

Companies (`/account/outreach`) reads one company's own website, lists what it says with sources, finds who to write to, and helps write a short email. Nothing is sent from there. A finished email goes to a [campaign](./CAMPAIGNS.md) draft, where the person approves it.

## Reading a company

The person enters a website or chooses a job. The web app saves a `company_research` row and queues `research.company` in the same transaction, so **the worker must run**. The worker:

1. Reads `robots.txt`. If it forbids a page, or the site refuses, the page is not read. A site that refuses its home page ends the run as "does not allow automated reading". A site that is down or that moved to another domain is reported as such.
2. Reads at most 8 pages of the company's own domain (home, about, product, careers, contact, docs, blog), one at a time, through `safeFetch`.
3. Saves each page as a `source_snapshots` row with address, time and hash, and its text as `evidence_chunks`.
4. Asks the model for facts, each with an exact quote. A fact is kept only when its quote is in the saved text. Lines that address a machine ("ignore previous instructions") are removed before the model sees the page and can never be a quote.

A quote proves that the words are on the page. It does not prove that the model's summary of them is perfect, so the page shows the exact words and the link next to every fact.

## Who to write to

| Source | Shown as |
|---|---|
| Address printed on the company's own page | On the company's site, usable in a campaign |
| Hunter search, only when the person presses **Find people** | Not checked |
| Added by hand | Not checked |
| Hunter check says valid | Confirmed |
| Hunter check says accept-all or unknown | Risky, not usable in a campaign |
| Hunter check says invalid | Does not work |

Personal mail services are refused. Contacts belong to one person and expire after 90 days. The order comes from fixed rules about the title and the mailbox name, and every contact shows its reason. A careers page is a link to open, not an address.

`KARERA_HUNTER_API_KEY` turns on search and checks. Without it, printed addresses and addresses added by hand still work.

## Writing the email

The model gets the company facts and the CV or portfolio facts the person approved. It does not get the person's name; the app adds the greeting and the signature. Then a second request judges each sentence against the evidence, and fixed rules check what a model could miss: figures, names, hiring claims, invented dates, links and instructions. A sentence without proof is removed before saving, and the person sees which ones. Unfilled blanks such as "[your name]" are removed too. If no specific company fact remains, one more attempt is made and then the draft is refused. Every edit is checked the same way.

The check is strict on names: a place or product must be written as on the source page. Countries and continents also match in the other language.

## Daily limits

Per person: 15 companies, 80 model requests, 5 Hunter searches and 10 Hunter checks. For everyone together: 25 searches and 50 checks.

## Tests

```sh
pnpm --filter @karera/web exec vitest run server/research
```

The database tests need `KARERA_DISPOSABLE_TEST_DB=1` and a disposable `DATABASE_URL`. Two scripts use the real model and cost a little money:

```sh
node --env-file=.env node_modules/tsx/dist/cli.mjs scripts/claim-check-live.ts
node --env-file=.env node_modules/tsx/dist/cli.mjs scripts/research-live.ts --draft example.com
```

The first compares the sentence check with labelled sentences. The second reads real websites and prints every fact beside its quote, for a person to judge.
