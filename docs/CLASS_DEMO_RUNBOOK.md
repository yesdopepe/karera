# Karera classroom demo and staging runbook

## Live rehearsal: from a CV to a prepared application in the chat

Use a local checkout with a Together key and the worker running. Write down the commit first. Use a new account and an invented CV. The live list of jobs changes, so try the same requests on the day.

1. Press **+** in the message box and save the CV. Approve the work facts that are right.
2. Write "Find remote data jobs in Europe". Open a source or a step to show where a result comes from.
3. Answer one question with a button and one in your own words. Ask for the jobs again and point at the reasons.
4. Press **Apply** on a Greenhouse or Lever job, then **Open form**. Show the source of each answer and the questions left blank. Do not submit in class. Many live forms check for a person, so expect the hand-over with answers to copy.
5. Write "Yes, send it" to show that words are not an approval.

If the model does not answer, the chat says so. Say it as well, and go on with the buttons.

## Four minutes: when should Karera leave an answer blank?

Use a disposable account that has **no saved contact or work facts**, with the worker running. Sign in off-screen. Use the synthetic sentence below, not a real CV. The worker opens the employer's public form and blocks every request that could change something, so nothing reaches the employer.

1. **Start without evidence.** Open **Applications**, paste the link of an open Greenhouse or Lever job and choose **Prepare application**. Required questions with no approved answer are listed as missing. If the job has closed, use another link.
2. **Approve one fact.** In **Settings → CV and details**, save this under the work facts as the project contribution:

   > I built an AI-assisted code review and testing tool to prevent regressions. It reduced flaky test failures.
3. **Prepare again.** Open the application, tick **Draft open questions with AI**, and update the preview. A drafted answer shows the sentence it came from. Read it before you keep it.
4. **Withdraw and recheck.** Remove the work facts and prepare another job. The project question should be blank again. Remove the applications and sign out.

**What to say:** “Karera uses only facts you approved, and shows where each answer came from. You decide whether it is sent.” The [rehearsal record](RELEASE_EVIDENCE.md) distinguishes hosted observations from tests.

## If Preview or the posting is unavailable

Before class, install dependencies from the repository root with Node 22 and pnpm 10.22.0: `pnpm install --frozen-lockfile`. Rehearse both commands below. After installation, they need no account, database, network or provider key.

```sh
pnpm --filter @karera/web exec vitest run app/account/application-preview/greenhouse/employer-answer.test.ts
pnpm --dir apps/web exec vitest run --root ../.. evaluation/q3/draft-replay.test.ts
```

Show the [matching and abstention examples](../apps/web/app/account/application-preview/greenhouse/employer-answer.test.ts) and the [frozen replay assertions](../evaluation/q3/draft-replay.test.ts) beside the test results. Label this **offline replay**, not a live form or browser test. The tests include an unrelated project and an unapproved profile. Neither supplies an answer.

## Rehearse locally

Use Node 22 and pnpm 10.22.0 (`corepack enable`). Run `pnpm install --frozen-lockfile`. Copy `.env.example` to `apps/web/.env.local` for Next.js. Use a fresh local/disposable PostgreSQL database. Set `DATABASE_URL` and (if separate) `DATABASE_MIGRATION_URL` in your shell when running `pnpm --filter @karera/web db:migrate`; the Next-only `.env.local` file is not loaded by Drizzle. Set `BETTER_AUTH_URL=http://localhost:3000` and independently generate a long random `BETTER_AUTH_SECRET`. Never commit local environment files.

Run `pnpm --filter @karera/web dev`. Visit `http://localhost:3000/sign-in` with a disposable local account, then start a chat. Use the rehearsal above or run the offline tests. The old public classroom route is no longer part of the app.

## Verify the backend separately

Check `/api/health` and `/api/ready`. Use the isolated local database and [Postman collection](postman/Karera.postman_collection.json) per [the quickstart](postman/README.md). Do not point tests that create test users or seed approvals at a database with real users. Unit/transport tests, database migration and HTTP integration results are independent evidence; the approval API does not dispatch email.

## Deploy a Vercel preview

1. Sign in to Vercel, authorize GitHub for this repo, and import Karera as Next.js. Set the root directory to `apps/web` and allow the build to include files outside that directory. Use Node 22 and the repository's pinned pnpm version. Use a preview branch until its deployment and checks are verified.
2. Use a dedicated test Supabase project and keep its Data API disabled if unused by Karera. Apply migrations once from a trusted terminal using a direct connection or the session pooler, not automatically in each build. Keep the runtime URL and migration URL separate where runtime uses the transaction pooler.
3. Add `DATABASE_URL`, a newly generated `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `NEXT_PUBLIC_APP_URL` as preview environment variables. Use the exact preview hostname for auth and configure additional trusted origins explicitly if needed. If the provider requires a database CA, set `DATABASE_SSL_CA_BASE64` from its verified certificate. Do not copy secrets into Postman or logs.
4. Verify the database readiness endpoint and exercise sign-in via the deployed origin. Validate rate limits behind the hosting proxy before exposing the backend widely. A dry-run rehearsal needs no Gmail or Google OAuth; leave them unset. Deploy the FastAPI preference service separately only when using its functionality.

No hosted environment or production data is required for classroom rehearsal. Do not report a hosted deployment, real delivery, or external data integration unless independently verified.
