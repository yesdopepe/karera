# Sign-in

Karera uses Better Auth with PostgreSQL. The settings are in [`apps/web/server/auth`](../apps/web/server/auth).

- **Email and password.** 12 to 128 characters, stored as a hash. Changing it signs out the other devices.
- **Google**, only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. Tokens are encrypted before they are stored, and Google's ID token is not kept.
- **Gmail** is connected separately in Settings and may be a different address. See [Campaigns and Gmail](CAMPAIGNS.md).
- **Sessions** last seven days and are checked in the database, so signing a device out works at once.

| Limit | In 60 seconds |
|---|---|
| Sign in with email | 8 |
| Create an account | 5 |
| Everything else in `/api/auth` | 100 |

The counters are in the database, so they hold for several servers.

## Rules for code

- Take the user id from `getServerSession` or `requireServerSession`. Never accept one from the browser.
- Set `AUTH_TRUSTED_IP_HEADER` only to a header that your proxy always overwrites. Otherwise people could choose their own rate limit.

## Not there

Karera sends no email of its own. It does not confirm a new address, and **a forgotten password cannot be reset**. There is no second factor.
