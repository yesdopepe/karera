# Data dictionary

Karera keeps everything in one PostgreSQL 17 database. The tables are defined in [`apps/web/server/db/schema`](../apps/web/server/db/schema), and the SQL is in [`apps/web/drizzle`](../apps/web/drizzle), migrations 0000 to 0005. There are 41 tables in the `public` schema. The [data model diagram](diagrams/data-model.mmd) shows how the main ones connect.

"Leaves with" says what deletes a row: the account, or another record it belongs to.

## Account

The names follow Better Auth.

| Table | What it holds | Rules |
|---|---|---|
| `user` | Name, email and picture address | One row per email |
| `session` | Signed-in devices, with address and browser | Unique token. Leaves with the user |
| `account` | How a person signs in. Google tokens are encrypted, passwords are hashed, Google ID tokens are not stored | Unique provider and provider account. Leaves with the user |
| `verification` | Short-lived codes | Removed after they run out |
| `rateLimit` | Counters for sign-in limits and for daily budgets of the model and Hunter | The budget key holds a hash of the user id. Removed after 2 days |

## Person

| Table | What it holds | Rules |
|---|---|---|
| `candidate_profiles` | One profile per person. `profile_data` has separate parts for contact details and job preferences, each saved only after the person confirms it | Leaves with the user |
| `candidate_resumes` | The original CV file | One PDF or DOCX per person, at most 3 MiB. A new file gets a new `revision` |
| `portfolio_records` | Single facts about the person, from the CV or typed, that job ranking, emails, form answers and the chat use | Used only when `user_approved` is true. Leaves with the profile |
| `saved_answers` | Answers to form questions that the person asked Karera to remember | One per person and question |
| `profile_embeddings` | Numbers that describe the approved facts, for comparing with jobs. The text is not copied, only its hash | Leaves with the profile |

## Preferences

| Table | What it holds | Rules |
|---|---|---|
| `preference_responses` | Each question, the answer, its structured meaning and the expected gain in bits | One per round. Leaves with the profile |
| `preference_states` | The latest weights and their uncertainty | One per profile, computed again after each answer |

## Jobs

Shared by everyone, except the last two tables.

| Table | What it holds | Rules |
|---|---|---|
| `companies` | Name, domain and website | One per domain |
| `job_boards` | Public Greenhouse and Lever boards, when each was last read and whether that worked | One per provider, region and board name |
| `jobs` | One posting, with a copy of its current title, company and place for fast lists. `first_seen_at` and `last_seen_at` are fetch times | Unique source and source job id, so reading a board twice adds nothing |
| `job_versions` | Each version of a posting's text with fetch time and content hash | Unique job and hash. Older versions stay |
| `job_features` | Six facts a model read from one version, each with its quote in `evidence`. A fact the posting does not state is null | One per version and extraction version |
| `job_embeddings` | Numbers that describe one version, as a `real[]` column | One per version and model |
| `profile_matches` | How close each open job is to one approved profile | Leaves with the profile or the job |
| `job_marks` | Jobs a person saved or hid | Leaves with the user |

## Company research and contacts

| Table | What it holds | Rules |
|---|---|---|
| `source_snapshots` | A page Karera read: address, fetch time, hash and text | Unique address and hash |
| `evidence_chunks` | Passages of a page, so that a claim can point at one | Leaves with the page |
| `company_research` | One reading of a company for one person: status, pages, facts with quotes, careers links | Leaves with the user |
| `contacts` | People and addresses found for one person, with the source | Personal data. `expires_at` is 90 days after they were found |
| `contact_verifications` | Each check of an address, with its result and confidence | Only the latest result `verified` allows sending |
| `outreach_drafts` | One email per company reading and contact, with the source of each sentence and the sentences that were removed | Leaves with the research or the contact |

## Emails

| Table | What it holds | Rules |
|---|---|---|
| `campaigns` | Settings, sender, status and the reason it stopped | Points at the approval that covers it |
| `messages` | Every first email and follow-up with its text, plan and result | `idempotency_key` is unique. A partial unique index allows one first email per contact that was sent, is being sent or is not confirmed |
| `message_claims` | Which source supports a sentence | Exactly one of a page passage or a fact about the person |
| `gmail_connections` | The Gmail address a person sends from and the position in its history | Tokens stay in `account` |
| `suppressions` | Addresses a person must not write to again | One per person and address. Kept until the account is deleted |

## Applications

| Table | What it holds | Rules |
|---|---|---|
| `applications` | One prepared form: status, fields, answers, form hash and result | A partial unique index allows one submission per person and job, also when its result is not known |
| `application_screenshots` | The picture of the filled form | At most 5 MiB. Leaves with the application |

`applications.required_field_accuracy` is a left-over column that nothing fills in. The Q3 numbers come from [the evaluation](../evaluation/q3/product/README.md).

## Approvals and activity

| Table | What it holds | Rules |
|---|---|---|
| `workflows` | One row for each application or campaign that can ask for approval | Leaves with the user |
| `approvals` | What the person approved, its SHA-256 hash, and when it runs out | Checked again just before sending or submitting |
| `audit_events` | What Karera did, as ids and results. No passwords, tokens, CV text or email text | Deleted after 365 days |

## Chat

| Table | What it holds | Rules |
|---|---|---|
| `conversations` | One chat and its title | Leaves with the user |
| `conversation_turns` | One message and the reply, its status, and the tokens used | One running answer per chat |
| `conversation_steps` | One tool call: what the person sees and what the model was told | A finished one never runs again |
| `conversation_waits` | A stop until the person decides about one application or campaign | `approved` needs the id of a stored approval |
| `assistant_saved_conversations` | The single saved chat of earlier versions | Read once, moved to `conversations`, then deleted |

## Outside the `public` schema

- `karera_agent` holds the LangGraph checkpoints of each chat answer.
- `karera_queue` holds the pg-boss jobs. A job carries ids only.

## Who can read a row

The server uses one database user, so the code decides who sees what. Every query for a person's data takes the user id from the session, never from the browser. [A test](../apps/web/server/security/access.postgres.test.ts) calls every API procedure as a second person. Row-level security is on for every table without any policy, so a public database API can read nothing.

[Privacy times](../apps/web/server/account/purge.ts) are applied every night. Download and deletion cover every table; [a test](../apps/web/server/account/account-data.postgres.test.ts) reads the table list from the database.
