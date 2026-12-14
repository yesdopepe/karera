# Karera classroom demo and staging runbook

## Four minutes: when should Karera leave an answer blank?

Use the [protected #57 assistant](https://karera-auth-staging-g6ekxzcnm-phishbusts-projects.vercel.app/account/assistant) with an authorized, disposable account that has **no saved contact or work facts**. Sign in off-screen. Never clear another person's profile. Leave external model consent off. Use the synthetic sentence below, not a real CV. This is a read of a public form and a private Karera review, not a submission.

1. **Start without evidence.** In **Your message**, send `Prepare application for Greenhouse job 8935315002`. Select **Review the Greenhouse application**. Look for GitLab's question about building AI-assisted code review and testing tools. Expect “No matching approved project fact. Karera left this answer blank.” An expired posting or missing question is **not** evidence of abstention. Use the fallback below.
2. **Approve one fact.** Choose **Review approved work facts**. In **Project contribution** only, paste:

   > I built an AI-assisted code review and testing tool to prevent regressions. It reduced flaky test failures.

   Check the reuse permission and choose **Approve and save work facts**. Wait for “Reviewed work facts are approved for reuse.”
3. **Repeat the same command** in the assistant. Chat should report **1 project draft** without quoting the fact. Open the review again. Compare the draft with the exact sentence and expand **Show supporting evidence**. The project answer still needs human review. On the rehearsed form the count remained **0 auto-filled, 12 required questions needing attention**.
4. **Withdraw and recheck.** From **Review approved work facts**, select **Remove approved work facts**. Reopen a fresh review for that job, not a cached tab. The question should be blank again. Sign out. If a fresh review still shows the fact, stop and record the discrepancy without saving any personal data.

**What to say:** “Karera copies a matching, approved fact for review. It doesn't infer experience or mark a draft as complete.” The [rehearsal record](RELEASE_EVIDENCE.md) distinguishes hosted observations from tests. See [additional conversation and campaign checks](CONVERSATIONAL_DEMO_RUNBOOK.md) for a longer session.

## If Preview or the posting is unavailable

Before class, install dependencies from the repository root with Node 22 and pnpm 10.22.0: `pnpm install --frozen-lockfile`. Rehearse both commands below. After installation, they need no account, database, network or provider key.

```sh
pnpm --filter @karera/web exec vitest run server/assistant/agent.test.ts app/account/application-preview/greenhouse/employer-answer.test.ts
pnpm --dir apps/web exec vitest run --root ../.. evaluation/q3/draft-replay.test.ts
```

Show the [matching and abstention examples](../apps/web/app/account/application-preview/greenhouse/employer-answer.test.ts) and the [frozen replay assertions](../evaluation/q3/draft-replay.test.ts) beside the test results. Label this **offline replay**, not a live form or browser test. The tests include an unrelated project and an unapproved profile. Neither supplies an answer.

## Optional public UI tour (simulated)

Open [Karera's class demo](https://karera-class-demo.vercel.app/demo), click **Demo sign-in**, and walk through **Overview → Job tracker → Outreach → Activity**. Change a sample job stage or approve and simulate the Vidco draft to add a timeline entry. Demo sign-in uses only a temporary browser session. No real account, database, generated outreach, or email provider is connected. The public Vercel site is a standalone snapshot, not an automatic release from `main`.

## Rehearse locally

Use Node 22 and pnpm 10.22.0 (`corepack enable`). Run `pnpm install --frozen-lockfile`. Copy `.env.example` to `apps/web/.env.local` for Next.js. Use a fresh local/disposable PostgreSQL database. Set `DATABASE_URL` and (if separate) `DATABASE_MIGRATION_URL` in your shell when running `pnpm --filter @karera/web db:migrate`; the Next-only `.env.local` file is not loaded by Drizzle. Set `BETTER_AUTH_URL=http://localhost:3000` and independently generate a long random `BETTER_AUTH_SECRET`. Never commit local environment files.

Run `pnpm --filter @karera/web dev`. Visit `http://localhost:3000/demo`, click **Demo sign-in**, and open **Outreach**. Show the Vidco sources, edit the draft, approve it, edit again to invalidate the approval, reapprove, then produce one simulated receipt. The demo is a browser-only fixture. No actual email, OAuth, external fetch, live vacancy claim, or backend dispatch is involved. Refreshing resets the sample data and draft. **Sign out** clears the demo session.

## Verify the backend separately

Check `/api/health` and `/api/ready`. Use the isolated local database and [Postman collection](postman/Karera.postman_collection.json) per [the quickstart](postman/README.md). Do not point tests that create test users or seed approvals at a database with real users. Unit/transport tests, database migration and HTTP integration results are separate from the browser fixture; the approval API does not dispatch email.

## Deploy a Vercel preview

1. Sign in to Vercel, authorize GitHub for this repo, and import Karera as Next.js. Set the root directory to `apps/web` and allow the build to include files outside that directory. Use Node 22 and the repository's pinned pnpm version. Use a preview branch until its deployment and checks are verified.
2. Use a dedicated test Supabase project and keep its Data API disabled if unused by Karera. Apply migrations once from a trusted terminal using a direct connection or the session pooler, not automatically in each build. Keep the runtime URL and migration URL separate where runtime uses the transaction pooler.
3. Add `DATABASE_URL`, a newly generated `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `NEXT_PUBLIC_APP_URL` as preview environment variables. Use the exact preview hostname for auth and configure additional trusted origins explicitly if needed. If the provider requires a database CA, set `DATABASE_SSL_CA_BASE64` from its verified certificate. Do not copy secrets into Postman or logs.
4. Verify the database readiness endpoint and exercise sign-in via the deployed origin. Validate rate limits behind the hosting proxy before exposing the backend widely. The classroom fixture itself requires no Gmail or Google OAuth; leave them unset. Deploy the FastAPI preference service separately only when using its functionality.

No hosted environment or production data is required for classroom rehearsal. Do not report a hosted deployment, real delivery, or external data integration unless independently verified.
