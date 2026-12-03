# Karera classroom demo and staging runbook

## Show the hosted classroom demo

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
