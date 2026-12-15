# Karera API: Postman quickstart

Download [Karera.postman_collection.json](Karera.postman_collection.json). In Postman choose **Import → Files** and select that JSON file, not the GitHub HTML page or this README. Use either the desktop app or the web app with the [Postman Desktop Agent](https://learning.postman.com/docs/getting-started/basics/about-postman-agent) selected for localhost. The Cloud Agent cannot reach your local app.

## Run locally first

1. Install dependencies with `pnpm install`. Configure the repo's `.env.example` for **disposable Postgres** and set `BETTER_AUTH_URL=http://localhost:3000` with a generated `BETTER_AUTH_SECRET`. Export `DATABASE_URL` in the shell that runs migrations; the web app’s `.env.local` does not configure Drizzle. Keep actual secrets out of Postman.
2. Start the database, apply the migration (`pnpm --filter @karera/web db:migrate`), and start the web app (`pnpm --filter @karera/web dev`).
3. Leave the collection's `baseUrl` at `http://localhost:3000`. Run **01 • Health and auth boundary** to check liveness, database readiness, and an expected unauthenticated 401. The 401 is a passing assertion.
4. Run the entire **02 • Synthetic authenticated smoke** folder, in order, in Collection Runner. Do not run its requests out of order; sign-in cookies and the generated workflow ID live only within that run. Keep response persistence off and do not share the runner console or response export.

For a disposable hosted preview, set `baseUrl` to the preview's **HTTPS origin** without a path and `allowHostedPreview` to `YES_TEST_ONLY`. The preview must allow access to the API and the auth configuration must trust that origin. Do not use production or a shared customer database. This explicit opt-in is a guard against accidental hosted writes, not independent verification of the destination.

## What this checks

| Area | Expected behavior |
| --- | --- |
| Operations | App liveness, DB readiness, tRPC ping with request ID |
| Auth | Anonymous account lookup is blocked; two synthetic sign-ins produce distinct sessions |
| Profile | Create and read a synthetic profile; delete it with the explicit confirmation literal and verify it is gone |
| Workflows | Validate input; create, read, list and cancel an owner-scoped test workflow; reject repeated cancellation |
| Isolation | Peer receives a 404 for the owner's workflow and cannot see it in the peer list |
| Assistant | Anonymous chat is rejected. Signed-in “Plan a campaign” explains that campaigns are not connected and links to single-draft review, not a send receipt. This prompt does not call the model. |
| Approval queue | Fresh user has no pending approvals |

The smoke run creates two uniquely named `@example.com` users, revokes their sessions at the end, and cancels its workflow. The synthetic users, cancelled workflow, and audit rows remain in the disposable database; reset that database when finished. No Google OAuth credentials, API keys, or Gmail tokens are required.

## Scope and troubleshooting

- This checks HTTP API behavior, **not** a browser or email end-to-end run. In the runtime branch, `workflow.create` writes generic draft state and `approval.decide` changes a previously created approval. Neither sends email. The collection does not call `approval.decide` or enqueue delivery. The separate [early demo runbook](../EARLY_DEMO.md) covers the clearly labeled CLI dry-run.
- A ready endpoint returning 503 means the database is not reachable. An auth POST returning 403 usually calls for comparing the request `Origin` to the configured auth/trusted origins. A 401 on an authenticated request calls for checking the preceding sign-in and running the whole folder in order.
- In HTTPS mode, a missing Better Auth session cookie or an HTML body can indicate a redirect or preview access gate. Fix staging access instead of following redirects; the collection disables automatic redirects and the cookie jar to keep the two synthetic sessions distinct.
