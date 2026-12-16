# Resumable application agent

This work implements the runtime core and an opt-in assistant workspace for issue #9.
It does not enable external actions.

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

## Workspace opt-in and recovery

The workspace exposes one application task per signed-in account. Start is
explicit and stores the role and task state, not the full chat. The UI discovers
the current task from the account after page reloads or ambiguous responses,
even if the browser lost the original run ID. The database uniqueness rule
prevents a second start racing with recovery. Remove requires a confirmation
and purges that task's checkpoints; it is not a background cancellation or an
application withdrawal. Source, prepared field count, unknown fields and final
review link are shown near the composer. The recap also shows the exact saved
role and whether location was answered, including an explicit “Any location”.
This is only the current task’s search, not a change to account preferences.

The authenticated endpoint is disabled unless `KARERA_APPLICATION_RUNS=1`,
the private tables and unique index exist, and the deployment is not Vercel
Production. Deployment should not enable the flag until the staging schema and
privileges have been verified. Before wider release: add rate quotas and test
the hosted entry point, including authorization and network interruption. Email
and ATS submission require separate operations and versioned approvals.
