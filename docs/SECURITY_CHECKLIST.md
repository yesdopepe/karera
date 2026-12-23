# Karera security checklist

This check applies to the current prototype, not a certification or a claim that production integrations are enabled.

| Boundary | How to verify |
|---|---|
| External job data is read-only | Public adapters use fixed official providers, bounded parsing, inert data extraction, and disabled redirects. See the provider tests under `apps/web/server/leads/`. Employer pages are never trusted as instructions. |
| Tool and model boundaries | `apps/web/server/assistant/openai-intent.test.ts` checks endpoint allowlisting and closed response schemas. Real calls, when enabled, receive only a consented vocabulary projection. An external suggestion cannot grant approval. |
| Together usage bound | Only eligible provider attempts claim one of 12 slots per signed-in account per fixed 15-minute PostgreSQL window. Quota/DB failure leaves local search available. No new migration or runtime key. This is not a project-wide spend cap or signup control; maintain those independently before public launch. |
| Tenant isolation and safe errors | Run the signed-in HTTP smoke on fresh loopback PostgreSQL. It tests unauthenticated and peer denial, session ownership, version-bound approval and generic error responses. The synthetic tRPC reporter tests check that application logs contain neither raw unmatched paths nor request/session content. These checks do not inspect platform logs. |
| Email needs an exact approval | `server/campaigns/campaign.postgres.test.ts` checks ownership, stale and changed approvals, suppression, the shared daily limit, one first email per person and no resend after an unconfirmed result. `KARERA_DELIVERY_MODE` stays `allowlist` unless set to `live`. |
| Google tokens | Better Auth encrypts access and refresh tokens at rest. The browser-facing token routes are closed, tokens are refreshed on the server only, and disconnecting revokes them at Google. |
| Secret hygiene | Run `python3 scripts/test-secret-hygiene.py` then `python3 scripts/secret-hygiene.py` in the checkout; CI does both. The preflight reports paths, line numbers, and rules only. It checks tracked files for known credential signatures, credential filenames, selected literal env assignments and password-bearing Supabase/Neon URLs. |
| Environment separation | Keep runtime and migration database credentials separate. Keep secrets out of commits, issues, test artifacts and logs. Only use disposable test data for smoke tests. |

The secret preflight is not a complete scanner. It does not inspect history, binary proposal attachments, ignored local files, symlink targets, remote logs, or every credential format. Before release, check the reachable history with a full redacting scanner, audit staging logs and separate environment scopes. If a credential is exposed, rotate it; removing it from the latest commit is not enough.

Open for this issue: independent review of all fetch destinations and trust boundaries, a recorded adversarial test checklist for external text in every workflow, runtime log-masking verification across preview/worker, and a complete repository/history scan. Keep [#13](https://github.com/yesdopepe/karera/issues/13) open until those are recorded.
