# Resumable application agent

This change implements the testable runtime core for issue #9, stacked on #40.
It does not change the current Preview chatbot or enable external actions.

1. Record an account-owned, immutable goal before Graph starts.
2. Interrupt on missing location. There is no network call in that node.
3. Resume from the same run after a fresh process or graph. Search and
   application preparation are distinct, synchronously checkpointed nodes.
4. Return an artifact with a stable run ID, public source, coverage count and
   unknown required questions. A duplicate resume reuses the same result.

The worker receives read capabilities only. It uses approved contact values in
memory to calculate coverage and never saves them to checkpoints. User identity
is checked in PostgreSQL before constructing the graph, not passed by a caller
inside model-controlled state. A row lock serializes writes to a run; the
checkpoint saver requires a separate pool so it does not contend for the same
pool slot. After a failure an unfinished **read** can be repeated, but completed
postings and artifacts are checkpointed. This is not a design for exactly-once
external side effects.

The dedicated `karera_agent` schema must stay outside any Supabase Data API
configuration. Run `PostgresSaver.setup()` explicitly as an admin deployment
step, never during requests, and apply the ownership SQL on the same verified
database. Do not grant browser-facing roles schema access. The ownership
record cascades from account deletion; deleting that record prunes the private
checkpoints. The integration test initializes both on disposable PostgreSQL.

Before rollout: wire authenticated controls into the chat, add an explicit run
cancellation path and per-owner quotas, validate Preview migration privileges,
and exercise restart/replay through the hosted HTTP entry point. Email and ATS
submission require separate operations and versioned approvals.
