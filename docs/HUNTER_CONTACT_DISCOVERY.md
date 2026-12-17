# Hunter contact discovery (read-only)

The server adapter calls [Hunter v2 Domain Search](https://hunter.io/api-documentation/v2#domain-search) with a confirmed company domain. It requests a single page of up to ten named work contacts, with public-source provenance. It sends the key only in the documented `X-API-KEY` header. Hunter may charge search credits for a successful lookup, so the adapter neither retries nor paginates.

## Protected Preview setup

- `KARERA_HUNTER_API_KEY`: Hunter API key, stored as a sensitive server-only Preview variable. Never prefix it with `NEXT_PUBLIC_`, put it in a URL, or paste it into a chat, commit, fixture, or log.
- `KARERA_HUNTER_ALLOWED_DOMAINS`: comma-separated exact company domains first confirmed by the operator, for example `example.com,example.org`. No wildcards, account email addresses, or full URLs.
- The signed-in Outreach workspace offers the exact reviewed company domain `docker.com`. An explicit click starts one same-origin lookup. The server checks the session owner and approved catalog, then atomically admits at most one lookup per owner and eight for the application per UTC day. No background retries, model tools or contact persistence.

A result is a **candidate**, not a verified recipient or consent to contact them. It must have the exact company email suffix plus a currently listed HTTPS source on the company domain or a subdomain, reported by Hunter. Other domains, inferred addresses, stale-source rows, and rows without a current company source are skipped. Karera does not fetch those URLs or independently verify the claim. Keep these details out of third-party model prompts and diagnostics; show the source and uncertainty to the owner for review. Any future draft or external action requires its separate controls; this adapter never sends, submits, or persists a contact.
