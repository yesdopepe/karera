# Hunter contact discovery (server adapter only)

The unwired adapter calls [Hunter v2 Domain Search](https://hunter.io/api-documentation/v2#domain-search) with a confirmed company domain. It requests a single page of up to ten named work contacts, with public-source provenance. It sends the key only in the documented `X-API-KEY` header. Hunter may charge search credits for a successful lookup, so the adapter neither retries nor paginates.

## Preview setup when wired

- `KARERA_HUNTER_API_KEY`: Hunter API key, stored as a sensitive server-only Preview variable. Never prefix it with `NEXT_PUBLIC_`, put it in a URL, or paste it into a chat, commit, fixture, or log.
- `KARERA_HUNTER_ALLOWED_DOMAINS`: comma-separated exact company domains first confirmed by the operator, for example `example.com,example.org`. No wildcards, account email addresses, or full URLs.
- Have a signed-in owner confirm the exact company domain and the one paid lookup. Supply an owner-bound, server-checked confirmation via the adapter's `authorizeDomain(domain, signal)` callback. Bind approval to this request and consume it once. Do not wire the adapter as a free-form model tool or accept a client boolean as authorization. The route also needs per-owner and project-wide admission caps and minimal retention. This adapter does not configure a route, read environment variables directly, or create its own grants.

A result is a **candidate**, not a verified recipient or consent to contact them. It must have the exact company email suffix plus a currently listed HTTPS source on the company domain or a subdomain, reported by Hunter. Other domains, inferred addresses, stale-source rows, and rows without a current company source are skipped. Karera does not fetch those URLs or independently verify the claim. Keep these details out of third-party model prompts and diagnostics; show the source and uncertainty to the owner for review. Any future draft or external action requires its separate controls; this adapter never sends, submits, or persists a contact.
