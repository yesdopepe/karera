# Karera API: Postman quickstart

## Import the collection

1. Open [Karera.postman_collection.json](Karera.postman_collection.json). On GitHub, click **Raw** and save the displayed file as `Karera.postman_collection.json`; from a local checkout, use the file directly. If the saved file begins with `<!DOCTYPE html>` or ends in `.html`, you saved GitHub’s viewer, not the collection.
2. In Postman, click **Import** and select or drop the JSON file. You can also paste the raw JSON into the Import dialog. Import it as a **collection** named **Karera API | Safe smoke checks**, not as an environment. No second file or Postman API key is needed.
3. To **run** against localhost, use the desktop app or use Postman in your browser with the [Postman Desktop Agent](https://learning.postman.com/docs/getting-started/basics/about-postman-agent) selected. The web app can import the file without the agent, but its Cloud Agent cannot reach your local app.

## Run locally first

1. Install dependencies with `pnpm install`. Configure the repo's `.env.example` for **disposable Postgres** and set `BETTER_AUTH_URL=http://localhost:3000` with a generated `BETTER_AUTH_SECRET`. Export `DATABASE_URL` in the shell that runs migrations; the web app’s `.env.local` does not configure Drizzle. Keep actual secrets out of Postman.
2. Start the database, apply the migration (`pnpm --filter @karera/web db:migrate`), and start the web app (`pnpm --filter @karera/web dev`).
3. Leave the collection's `baseUrl` at `http://localhost:3000`. Run **01 • Health and auth boundary** to check liveness, database readiness, and an expected unauthenticated 401. The 401 is a passing assertion.
4. Run the entire **02 • Synthetic authenticated smoke** folder, in order, in Collection Runner. Do not run its requests out of order; sign-in cookies and the generated workflow ID live only within that run.
5. For the newer chat controls, select and run **03 • Local campaign drafts and review queue** separately. It starts with fresh synthetic accounts. You don't need folder 02 first. Keep response persistence off in both runs, and don't share session cookies, runner output, or response exports.

For a disposable hosted preview, set `baseUrl` to the preview's **HTTPS origin** without a path and `allowHostedPreview` to `YES_TEST_ONLY`. The preview must allow access to the API and the auth configuration must trust that origin. Do not use production or a shared customer database. This explicit opt-in is a guard against accidental hosted writes, not independent verification of the destination. Select only folders **01** or **02** on a disposable Preview. Folder **03** rejects non-loopback origins, even with this opt-in.

## What this checks

| Area | Expected behavior |
| --- | --- |
| Operations | App liveness, DB readiness, tRPC ping with request ID |
| Auth | Anonymous account lookup is blocked; two synthetic sign-ins produce distinct sessions |
| Profile | Create and read a synthetic profile; delete it with the explicit confirmation literal and verify it is gone |
| Workflows | Validate input; create, read, list and cancel an owner-scoped test workflow; reject repeated cancellation |
| Isolation | Peer receives a 404 for the owner's workflow and cannot see it in the peer list |
| Assistant | Anonymous chat is rejected. A direct signed-in “Plan a campaign” API call links to single-draft review, not a send receipt. This prompt does not call the model; the in-chat campaign planner uses a separate API. |
| Source-backed outreach | Anonymous research is blocked; a hiring claim is unsupported; an unlisted company is rejected; a draft without saved evidence is rejected; no pilot review was saved |
| Approval queue | Fresh user has no pending approvals |
| Local campaign planning (03) | Anonymous reads fail; owner starts empty, saves one draft and can list it again; another account sees no plan. The response returns a draft only, not a receipt. |
| Local pending outreach (03) | Anonymous reads fail. The outreach review queue stays empty after the campaign plan is saved, for both the owner and the peer. |

Folder 03 uses `GET/PUT /api/assistant/campaign-plans` and `GET /api/trpc/outreach.pending`. A saved plan is not an outreach review. Its follow-up days are planning notes, not a schedule. These API checks don't verify delivery or positive pending-review results; they never call a send or approve endpoint.

These outreach checks do not fetch public company pages or create a review. To show a successful source → draft → dry-run receipt with no mail, use the existing [fixture-backed HTTP smoke](../../apps/web/scripts/http-flow.mjs). It starts its own local production server with [synthetic provider responses](../../apps/web/scripts/career-agent-http-fixtures.cjs). With a production build, export `DATABASE_URL` for a migrated, disposable `karera_test` database on literal loopback (`127.0.0.1` or `[::1]`), including an explicit port and no query or fragment. For port 5432, run `KARERA_DISPOSABLE_TEST_DB=1 KARERA_HTTP_TEST_DB_PORT=5432 node apps/web/scripts/http-flow.mjs` from the repository root; use the port from your URL if different. Its signed-in outreach check verifies a single receipt and zero emails. It is not a hosted or Postman Runner result.

Each authenticated folder creates two uniquely named synthetic users and revokes their sessions at the end. Folder 02 cancels its workflow. Folder 03 saves a draft only. Users, any cancelled workflow, the draft and audit rows remain in the disposable database; reset that database when finished. No Google OAuth credentials, API keys, or Gmail tokens are required.

## Scope and troubleshooting

- This checks HTTP API behavior, **not** a browser or email end-to-end run. In the runtime branch, `workflow.create` writes generic draft state and `approval.decide` changes a previously created approval. Neither sends email. The collection does not call `approval.decide` or `outreach.approve` and never enqueues delivery. The separate [early demo runbook](../EARLY_DEMO.md) covers the clearly labeled CLI dry-run.
- A ready endpoint returning 503 means the database is not reachable. An auth POST returning 403 usually calls for comparing the request `Origin` to the configured auth/trusted origins. A 401 on an authenticated request calls for checking the preceding sign-in and running the whole folder in order.
- In HTTPS mode, a missing Better Auth session cookie or an HTML body can indicate a redirect or preview access gate. Fix staging access instead of following redirects; the collection disables automatic redirects and the cookie jar to keep the two synthetic sessions distinct.
