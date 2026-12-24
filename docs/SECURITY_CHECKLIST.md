# Karera security checklist

What Karera protects, how, and the test that proves it. This is the team's own review. It is not an outside audit or a certification.

Run the evidence from `apps/web` against a disposable database:

```sh
KARERA_DISPOSABLE_TEST_DB=1 npx vitest run server/security server/account server/api server/observability
pnpm e2e
```

## Who may do what

| Rule | How it works | Evidence |
|---|---|---|
| Every procedure has an access rule | A table marks each tRPC procedure as public, limited to your own records, or taking the id of a record. The test reads the list from the router, so a new procedure fails until it has a rule. | `server/security/access.postgres.test.ts` |
| Nobody reaches another person's records | The same test calls every procedure as a second person with the first person's ids, then compares the first person's rows before and after. The answer must equal the one for an id that does not exist. | `server/security/access.postgres.test.ts`, `e2e/specs/isolation.spec.ts` |
| Every route handler and account page refuses a visitor | The list is read from the `app` folder. A new route fails until it has a rule. | `e2e/specs/routes.spec.ts` |
| Every server action asks who is calling | A static check of each exported function in a `"use server"` file. | `server/security/boundaries.test.ts` |
| Emails and applications need an exact approval | The approval covers a hash of the text on screen, runs out, and is checked again just before sending. | `server/campaigns/campaign.postgres.test.ts`, `server/applications/browser/visit.test.ts` |

## Requests and pages

| Rule | How it works | Evidence |
|---|---|---|
| Only Karera's own pages can change something | `proxy.ts` refuses a POST, PUT, PATCH or DELETE without a trusted `Origin` (403). | `server/security/http-policy.test.ts`, `e2e/specs/api.spec.ts` |
| Large bodies are refused | A body over the limit gets 413. A body without a length gets 411. | `server/security/http-policy.test.ts` |
| Scripts need a fresh nonce | The content policy allows scripts with this response's nonce only. Pages cannot be framed. The development server also allows `unsafe-eval`; the production build does not. | `server/security/http-policy.test.ts`, `e2e/specs/api.spec.ts` |
| Costly work is limited per person | `server/trpc/limits.ts` sets a limit per minute for procedures that call a model, a paid lookup or another site. Every other change has a general limit. Features also have daily budgets. | `server/security/access.postgres.test.ts` |

Styles still allow `unsafe-inline`, because Next.js and React write style attributes.

## Where data goes

This is every place the server contacts, apart from its own database. `server/security/boundaries.test.ts` fails when a server file that can reach the network, or a host named in the code, is missing here.

| Destination | What is sent | What limits it | Code |
|---|---|---|---|
| `api.together.ai` | Text for one task: a posting, page passages, approved facts, an email draft, a chat with the results of its tools, or a CV without the contact details Karera recognises, after the person presses the button that says so | Fixed address, redirects refused, a budget claimed first | `server/llm/client.ts`, `server/llm/chat.ts` |
| `boards-api.greenhouse.io`, `api.lever.co`, `api.eu.lever.co` | A board name and posting id | Fixed hosts, read only | `server/jobs/feed.ts`, `server/leads/public-leads.ts`, `server/leads/greenhouse-questions.ts`, `server/leads/job-corpus.ts`, `server/trpc/routers/application.ts` |
| `jobs.lever.co`, `jobs.eu.lever.co`, `job-boards.greenhouse.io` | Public form page: a posting id only | Fixed hosts, read only | `server/leads/lever-form.ts` |
| The employer's form at Greenhouse or Lever | The answers and CV the person approved | A browser that reaches only that provider's hosts through a local tunnel. One submission, after approval. It stops at a CAPTCHA or sign-in page. | `server/applications/browser/session.ts`, `server/applications/browser/tunnel.ts` |
| Company websites | A page address | `safeFetch`, robots.txt, the company's own domain, eight pages | `server/security/safe-fetch.ts`, `server/research/run.ts`, `server/research/site.ts` |
| `api.hunter.io` | A company domain, or one address to check | Fixed address, key in a header, a daily budget per person | `server/research/hunter.ts` |
| `oauth2.googleapis.com` | Google tokens, to refresh or revoke | Fixed address | `server/mail/google-oauth.ts`, `server/mail/connection.ts` |
| `gmail.googleapis.com` | Approved emails. Reads replies in Karera's own conversations. | Fixed address, redirects refused | `server/mail/gmail.ts` |
| The preference service | Job features and answers, without a name or address | Address from `PREFERENCE_SERVICE_URL` only | `server/preferences/service.ts` |
| Hugging Face | Nothing about a person. Downloads one pinned model. | Fixed model and revision. Text is embedded on the server. | `server/jobs/embedder.ts` |

`worker/index.ts` also opens a small local server for `/health` and `/ready`. It returns counts only.

The browser talks to Karera only. The content policy enforces it, and `boundaries.test.ts` checks the client code.

## Outside text

Job posts, company pages, emails and model answers are data. None of them can give an order.

| Attack | What stops it | Evidence |
|---|---|---|
| A page or posting tells the model what to do | Instructions are constants in the code. Outside text goes in a separate message. Answers must match a fixed schema. Only the chat has tools, and none of them can approve, submit or send. | `server/security/boundaries.test.ts`, `server/llm/client.test.ts`, `server/jobs/extract.test.ts` |
| Outside text in a chat calls a tool, changes a recipient or asks for approval | After outside text was read, tools that write or change data are refused until the person writes again. Recipients are stored contacts only. The test uses a model that obeys the attacker. | `server/chat/chat.postgres.test.ts` |
| "Yes" typed in a chat is taken as approval | Only the button under the exact content stores an approval. The chat reads it from the database. | `server/chat/chat.postgres.test.ts` |
| A page plants a false claim | A claim needs a quote found in the stored page and a second check. The test uses a model that obeys the attacker. | `server/research/claims.test.ts` |
| A draft carries an instruction or an invented fact | Sentences without a source are removed. | `server/research/draft.test.ts` |
| An address leads into the private network | HTTPS on port 443 only. Every resolved address must be public, and the connection uses the checked address. Each redirect is checked again. | `server/security/safe-fetch.test.ts` |
| A form sends answers somewhere else | The browser refuses every other host. | `server/applications/browser/visit.test.ts` |

## Secrets and personal data

| Rule | How it works | Evidence |
|---|---|---|
| Logs hold no secrets or personal data | Values are masked by name and by shape. Database errors lose their values. After each browser run, the product's logs are searched for the test people and the signing secret. | `server/observability/logger.test.ts`, `e2e/support/product.mts` |
| The browser receives no secret | The test reads every page and script it loads. A static check follows the imports of client files. | `e2e/specs/routes.spec.ts`, `server/security/boundaries.test.ts` |
| Google tokens are encrypted | Better Auth encrypts them at rest. Disconnecting revokes them at Google. | `server/campaigns/campaign.postgres.test.ts` |
| People can take their data and leave | Download and deletion cover every table. The test reads the table list from the database, so a new table fails until it is covered. | the database tests in `server/account`, `e2e/specs/account.spec.ts` |
| Old data goes away | A daily job removes expired contacts, old activity, closed approvals and old usage counts. | the database tests in `server/account` |
| No secret is committed | `python scripts/secret-hygiene.py` checks tracked files, and with `--history` every older version, for known key formats. | `scripts/test-secret-hygiene.py` |

If a secret is exposed, replace it. Removing it from the latest commit is not enough.

## Not covered

- Nobody outside the team has reviewed this.
- The secret check knows common key formats and Karera's own setting names. A key in another form is not found.
- The logs of a hosting provider have not been checked.
- Limits are per person. There is no spending cap for the whole installation and no limit on new accounts beyond the sign-up rate limit. Set a spending cap at each provider.
- Running code from a dependency is trusted. CI reports known problems only.
