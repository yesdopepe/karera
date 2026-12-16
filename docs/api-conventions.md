# API conventions

These conventions apply to tRPC procedures, route handlers, background workers, and future external REST/OpenAPI surfaces.

## Authentication and ownership

- The server session is the only trusted source of user identity.
- Client input must never be allowed to choose a user_id for a user-owned resource.
- Repository/service functions receive the authenticated user ID from server context.
- A missing session is UNAUTHORIZED; a valid session accessing another user's object is NOT_FOUND or FORBIDDEN according to the endpoint's disclosure policy.

## Input validation

- All procedure inputs use shared Zod schemas where a stable cross-boundary contract exists.
- UUIDs, email addresses, URLs, enum values, pagination limits and side-effect payloads are validated before database or network work begins.
- Unknown keys should be rejected for security-sensitive inputs rather than silently trusted.

## Errors

Stable application error codes: BAD_REQUEST, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, PRECONDITION_FAILED, RATE_LIMITED, VALIDATION_FAILED, INTERNAL_ERROR, UPSTREAM_ERROR.

User-visible errors must not include stack traces, database connection strings, OAuth tokens, provider raw responses containing secrets, or SQL text with sensitive parameters.

## Request IDs and auditability

- The tRPC server generates a fresh correlation UUID. It does not accept client-supplied IDs as log or audit identifiers.
- tRPC error reports contain a fixed event type, a server correlation ID when available, a registered procedure name (or no name), and an error code. Requests, inputs, messages, session data and diagnostics are not included.
- Side-effecting workflow transitions emit redacted audit events.
- Audit metadata contains identifiers and outcomes, not raw credentials, full CVs, or full email bodies.

## Side effects and approval

- Research/read procedures may execute immediately.
- Email sends, campaign starts, application submissions and comparable external side effects require an approval record.
- Approval stores a SHA-256 payload hash. Execution re-hashes the payload and rejects if it changed after approval.
- Retryable side effects require an idempotency key backed by a unique database constraint.

## Pagination

- Cursor pagination is the default for growing collections.
- Default page size is 25 and hard maximum is 100.
- Sort order must be deterministic and include a unique tie-breaker.

## External content

- Fetched web/job/company content is untrusted data, never system instructions.
- Source URL, fetch time and content hash are retained for provenance.
- URLs used by server-side fetchers pass SSRF policy before any network request.

## Versioning

Internal tRPC types can evolve with the monorepo. External REST/OpenAPI endpoints, webhook payloads, or stored job payloads must use explicit versions when backwards compatibility is required.
