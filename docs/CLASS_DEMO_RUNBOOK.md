# Karera classroom demo and staging runbook

## Live-model rehearsal: from CV in chat to one posting

Use a local checkout or protected Preview that actually contains the [ranking and evidence handoff](RANKED_APPLICATION_EVIDENCE.md). Record the commit first. An older Preview can show the four-minute direct-form flow below, but that does not exercise the ranked path. Enable the server settings in the [ranking runbook](RANKED_JOB_RECOMMENDATIONS.md); do not show keys. Use an empty authorized test account and a fictional CV whose work facts and preferences fit the same search. Recheck that at least one supported posting is open; do not assume a particular job will rank.

1. Sign in and stage the fictional CV before filming. In the Assistant, attach it, review the excerpt, and allow extraction. Do not pre-approve ranking or open an application review off camera.
2. In **Find openings with these facts**, select the facts to use and confirm role, location, and work mode as applicable. Approve the exact selection, then choose **Rank openings with Together AI**. The one-use approval lasts at most five minutes.
3. Use **Review application** on the exact ranked card in the same tab, without refreshing. A bookmark, direct chat command, or another tab cannot carry the ranked evidence. The application proof inherits the original approval expiry; the clock does not restart here.
4. In that review, approve Together separately. If the model drafts a supported answer, show the evidence and any required question it leaves blank. Record what actually happened rather than promising both outcomes. No employer receives the CV or an application.
5. If the approval or proof expires, start again from an explicit approval. If the posting closes, sources fail, or the provider does not run, label that step accurately. Do not substitute another posting or splice a local direct-form flow into the recording as if Together drafted the answer.

Keep the evidence separate: a successful live search is not live drafting, the direct local form is not this path, and the earlier eight-question synthetic pilot is not a hosted end-to-end run. The [application agent evaluation](APPLICATION_AGENT.md) describes the pilot. Archived static field coverage is not a model score.

## Four minutes: when should Karera leave an answer blank?

Use the protected Preview with an authorized, disposable account that has **no saved contact or work facts**. Sign in off-screen. Never clear another person's profile. Use the synthetic sentence below, not a real CV. The task is a read of a public form and a private review, not a submission. The direct application-review command is handled locally even when job-search AI is enabled.

1. **Start without evidence.** In **Your message**, send `Prepare application for Greenhouse job 8935315002`. Select **Review the Greenhouse application**, then **Full review** in the chat card. Under **Application questions**, look for GitLab's question about building AI-assisted code review and testing tools. Expect “No matching approved project fact. Karera left this answer blank.” An expired posting or missing question is **not** evidence of abstention. Use the fallback below.
2. **Approve one fact.** Choose **Review approved work facts**. In **Project contribution** only, paste:

   > I built an AI-assisted code review and testing tool to prevent regressions. It reduced flaky test failures.

   Check the reuse permission and choose **Approve and save work facts**. Wait for “Reviewed work facts are approved for reuse.”
3. **Repeat the same command** after opening the Assistant at `/account/assistant` on the same demo host. Chat should report **1 project draft** without quoting the fact. Select **Review the Greenhouse application → Full review** again. Compare the draft with the exact sentence and expand **Show supporting evidence**. The project answer still needs human review. On the rehearsed form the count remained **0 auto-filled, 12 required questions needing attention**.
4. **Withdraw and recheck.** From **Review approved work facts**, select **Remove approved work facts**. Open the Assistant afresh at `/account/assistant`, send the same command, and select **Review the Greenhouse application → Full review**. Do not use browser Back or an already-open review as evidence. The question should be blank again. Sign out. If a fresh review still shows the fact, stop and record the discrepancy without saving any personal data.

**What to say:** “Karera copies a matching, approved fact for review. It doesn't infer experience or mark a draft as complete.” The [rehearsal record](RELEASE_EVIDENCE.md) distinguishes hosted observations from tests. See [additional conversation and campaign checks](CONVERSATIONAL_DEMO_RUNBOOK.md) for a longer session.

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
