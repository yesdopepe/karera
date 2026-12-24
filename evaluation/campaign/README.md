# Campaign checks

Both commands run Karera's own code: the approval, the queue, and worker processes started the way production starts them. Only Google is replaced, by a local HTTP server ([fake-google.ts](../../apps/web/server/campaigns/test-fixtures/fake-google.ts)). [google-reroute.mjs](google-reroute.mjs) sends Google calls there and refuses every other outside address. All people are synthetic. No email leaves the computer.

## Fault injection

```sh
node evaluation/campaign/run.mjs
```

It starts a throwaway PostgreSQL, applies the migrations, runs two workers and writes [results.json](results.json). It takes about 18 minutes, because the workers use the real one-minute schedule. To run some cases only, add their ids; this does not change `results.json`.

To use your own disposable database, set `DATABASE_URL` to a loopback database whose name ends in `_eval` or `_test`.

What the stand-in accepted is the truth for every case. A case that ends with a second first email to anyone fails, whatever Karera's own records say.

## In Chrome

```sh
node evaluation/campaign/run.mjs --browser
```

Signs up with a password, refuses and then allows a different Gmail address at Google's consent step, combines and edits drafts, approves, waits for the real worker to send, gets a reply, sees the follow-up cancelled, handles an email Google did not confirm, pauses, loses the permission at Google while a page is open and gets it back, deletes a draft and disconnects. It checks both sizes and both themes with axe and fails on serious findings, sideways scrolling and console errors. Set `KARERA_EVAL_SHOTS` to a folder to keep the screenshots. It needs Google Chrome and port 3102.

## Limits

- Google's behaviour is modelled from its documentation. No real Gmail account was used.
- Waiting days for a follow-up is replaced by moving its planned time in the database, and the wait after a crash by moving the claim back six minutes.
- The time from an answer to the cancellation includes waiting for the next one-minute run. Real Gmail adds its own delay before a change is listed.
