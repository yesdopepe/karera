# Karera classroom demo and staging runbook

## Live-model rehearsal: from CV in chat to one posting

Use a local checkout or protected Preview that actually contains the [ranking and evidence handoff](RANKED_APPLICATION_EVIDENCE.md). Record the commit first. An older Preview can show the four-minute direct-form flow below, but that does not exercise the ranked path. Enable the server settings in the [ranking runbook](RANKED_JOB_RECOMMENDATIONS.md); do not show keys. Use an empty authorized test account and a fictional CV whose work facts and preferences fit the same search. Recheck that at least one supported posting is open; do not assume a particular job will rank.

1. Sign in and stage the fictional CV before filming. In the Assistant, attach it, review the excerpt, and allow extraction. Do not pre-approve ranking or open an application review off camera.
2. In **Find openings with these facts**, select the facts to use and confirm role, location, and work mode as applicable. Approve the exact selection, then choose **Rank openings with Together AI**. The one-use approval lasts at most five minutes.
3. Use **Review application** on a ranked card. It opens **Applications** with the job link filled in. Choose **Prepare application**.
4. Karera opens the employer's form, fills approved answers and shows a picture of it. Show the sources and the questions it left blank. Do not approve a submission in class. Most live forms check for a person, so expect the hand-over with answers to copy.
5. If the ranking approval expires, start again from an explicit approval. If the posting closes, sources fail, or the provider does not run, label that step accurately. Do not substitute another posting or splice a local direct-form flow into the recording as if Together drafted the answer.

Keep the evidence separate: a successful live search is not live drafting, the direct local form is not this path, and the earlier eight-question synthetic pilot is not a hosted end-to-end run. The [application agent evaluation](APPLICATION_AGENT.md) describes the pilot. Archived static field coverage is not a model score.

## Four minutes: when should Karera leave an answer blank?

Use a disposable account that has **no saved contact or work facts**, with the worker running. Sign in off-screen. Use the synthetic sentence below, not a real CV. The worker opens the employer's public form and blocks every request that could change something, so nothing reaches the employer.

1. **Start without evidence.** Open **Applications**, paste the link of an open Greenhouse or Lever job and choose **Prepare application**. Required questions with no approved answer are listed as missing. If the job has closed, use another link.
2. **Approve one fact.** In **Settings → CV and details**, save this under the work facts as the project contribution:

   > I built an AI-assisted code review and testing tool to prevent regressions. It reduced flaky test failures.
3. **Prepare again.** Open the application, tick **Draft open questions with AI**, and update the preview. A drafted answer shows the sentence it came from. Read it before you keep it.
4. **Withdraw and recheck.** Remove the work facts and prepare another job. The project question should be blank again. Remove the applications and sign out.

**What to say:** “Karera uses only facts you approved, and shows where each answer came from. You decide whether it is sent.” The [rehearsal record](RELEASE_EVIDENCE.md) distinguishes hosted observations from tests. See [additional conversation and campaign checks](CONVERSATIONAL_DEMO_RUNBOOK.md) for a longer session.

## If Preview or the posting is unavailable

Before class, install dependencies from the repository root with Node 22 and pnpm 10.22.0: `pnpm install --frozen-lockfile`. Rehearse both commands below. After installation, they need no account, database, network or provider key.

```sh
pnpm --filter @karera/web exec vitest run server/assistant/agent.test.ts app/account/application-preview/greenhouse/employer-answer.test.ts
pnpm --dir apps/web exec vitest run --root ../.. evaluation/q3/draft-replay.test.ts
```

Show the [matching and abstention examples](../apps/web/app/account/application-preview/greenhouse/employer-answer.test.ts) and the [frozen replay assertions](../evaluation/q3/draft-replay.test.ts) beside the test results. Label this **offline replay**, not a live form or browser test. The tests include an unrelated project and an unapproved profile. Neither supplies an answer.

## Rehearse locally

Use Node 22 and pnpm 10.22.0 (`corepack enable`). Run `pnpm install --frozen-lockfile`. Copy `.env.example` to `apps/web/.env.local` for Next.js. Use a fresh local/disposable PostgreSQL database. Set `DATABASE_URL` and (if separate) `DATABASE_MIGRATION_URL` in your shell when running `pnpm --filter @karera/web db:migrate`; the Next-only `.env.local` file is not loaded by Drizzle. Set `BETTER_AUTH_URL=http://localhost:3000` and independently generate a long random `BETTER_AUTH_SECRET`. Never commit local environment files.

Run `pnpm --filter @karera/web dev`. Visit `http://localhost:3000/sign-in` with a disposable local account, then open **Career workspace**. Use the rehearsal above or run the offline tests. The old public classroom route is no longer part of the app.

## Verify the backend separately

Check `/api/health` and `/api/ready`. Use the isolated local database and [Postman collection](postman/Karera.postman_collection.json) per [the quickstart](postman/README.md). Do not point tests that create test users or seed approvals at a database with real users. Unit/transport tests, database migration and HTTP integration results are independent evidence; the approval API does not dispatch email.

## Deploy a Vercel preview

1. Sign in to Vercel, authorize GitHub for this repo, and import Karera as Next.js. Set the root directory to `apps/web` and allow the build to include files outside that directory. Use Node 22 and the repository's pinned pnpm version. Use a preview branch until its deployment and checks are verified.
2. Use a dedicated test Supabase project and keep its Data API disabled if unused by Karera. Apply migrations once from a trusted terminal using a direct connection or the session pooler, not automatically in each build. Keep the runtime URL and migration URL separate where runtime uses the transaction pooler.
3. Add `DATABASE_URL`, a newly generated `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `NEXT_PUBLIC_APP_URL` as preview environment variables. Use the exact preview hostname for auth and configure additional trusted origins explicitly if needed. If the provider requires a database CA, set `DATABASE_SSL_CA_BASE64` from its verified certificate. Do not copy secrets into Postman or logs.
4. Verify the database readiness endpoint and exercise sign-in via the deployed origin. Validate rate limits behind the hosting proxy before exposing the backend widely. A dry-run rehearsal needs no Gmail or Google OAuth; leave them unset. Deploy the FastAPI preference service separately only when using its functionality.

No hosted environment or production data is required for classroom rehearsal. Do not report a hosted deployment, real delivery, or external data integration unless independently verified.
