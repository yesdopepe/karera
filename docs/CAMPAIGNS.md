# Campaigns and Gmail

A campaign sends emails from the person's own Gmail after one approval, and stops follow-ups when someone answers. A single email is a campaign with one person.

## Set up Google

1. In Google Cloud, enable the Gmail API and create an OAuth client of type "Web application".
2. Add the redirect address `<BETTER_AUTH_URL>/api/auth/callback/google`.
3. On the consent screen add the scopes `gmail.send` and `gmail.metadata`. While the app is in testing, add each Gmail address as a test user. Google ends testing permissions after seven days, and Karera then asks to reconnect.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for the web app and the worker, together with the same `BETTER_AUTH_SECRET` and `DATABASE_URL`.
5. Run the worker (`pnpm --filter @karera/web worker`). Without it nothing is sent and no reply is noticed.

`gmail.metadata` shows who wrote, the subject and technical headers. Karera cannot read the text of an email. An answer such as "no thanks" therefore counts as a reply: it stops the follow-ups, and the person chooses **Do not contact again** to block the address. An email with "unsubscribe" in the subject blocks it at once.

## Who can receive email

`KARERA_DELIVERY_MODE` is `allowlist` unless it is exactly `live`. In `allowlist` only addresses in `DEMO_ALLOWED_RECIPIENTS` get email. In both modes the latest check of the address must say `verified`. In `allowlist` the list itself is the check for an address added by hand, so the owner can test with a personal inbox. The app marks it as a test address. In `live` it counts for nothing.

## What one approval covers

The sender, the sender's name, every recipient, subject and body, the delays, the start time and the daily limit. Karera stores a SHA-256 of all of it. The page sends back the hash of the version on screen, so an approval of an older version is refused. An address or a text that could never be sent is refused here too. A draft that was not approved can be deleted, and then nothing of it is kept. Before each send the rows are hashed again, and a difference stops the campaign.

## Before each email

Under one lock per user, the worker checks that the approval is valid, the campaign is running, the address is still verified and not blocked, the email before it was sent, nobody replied and no email came back, the daily limit across all campaigns has room, and the delivery mode allows the address. For a follow-up it first reads the conversation at Google. It then records the attempt, commits, and calls Gmail once.

| Google's answer | What Karera does |
|---|---|
| 200 with ids | Sent |
| 429, a rate limit 403, or no connection was made | Not sent. Waits (`Retry-After` or 2 to 180 minutes), at most six tries, then pauses |
| 401 | Not sent. New token and one more try, then asks to reconnect |
| 400, or the email could not be written at all | Not sent, and not repeated |
| Timeout, lost connection, any 5xx, unreadable answer, worker crash | Not confirmed. Never sent again |

An unconfirmed email carries the header `X-Karera-Message-Id`. When it appears in the Sent folder Karera marks it as sent. Otherwise the person looks in Gmail and says what they found. After 24 hours its follow-ups are cancelled.

The worker looks for replies and returned emails every minute. A reply cancels the follow-ups to that person. A returned email or an unsubscribe also blocks the address for every campaign.

## Disconnect

Running campaigns pause, Karera revokes its permission at Google and deletes the tokens. If Google does not confirm, the page says so and links to Google's permissions page.

## Tests

- `server/campaigns/campaign.postgres.test.ts`: rules and faults against PostgreSQL and a local HTTP server in place of Google.
- [`evaluation/campaign`](../evaluation/campaign/README.md): the same with real worker processes, and the pages in Chrome.

Not verified: delivery through a real Gmail account. That needs the project owner's Google client and a test mailbox.
