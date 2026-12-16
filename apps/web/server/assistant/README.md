# Career conversation preview

- Open `/account/assistant` while signed in. The current transcript stays in the tab by default. **Save chat to account** explicitly stores one copy of completed messages/replies. After reload, **Your chats** in the navigation shows whether the signed-in account has a copy. Select **Resume saved chat** from an empty tab to restore it. An unsent message is never saved or overwritten by resume. **Update saved copy** is manual; **Start over** only clears this tab. **Delete saved copy** removes the account copy after confirmation without clearing this tab.
- `POST /api/assistant` requires the account session, an allowed workspace Origin, and a bounded JSON list of that conversation’s user turns. A request cannot select a profile owner; the saved-profile existence check uses the session user. Requests and replies are not persisted by this feature.
- With a [configured model provider](./openai-intent.md), Karera automatically interprets eligible job-search text and search suggestions. Only recognized public words from the latest turn leave the workspace for interpretation. No prior messages, account identifiers or profile contents go to the model. Ineligible turns, unconfigured workspaces and provider failures use the local rules.
- The model can suggest grounded role and location filters, not choose tools, URLs or actions. The server searches public boards, can inspect a supported posting and opens separate review pages. It never submits applications or sends email. See the [career agent architecture](../../../../docs/CAREER_AGENT_ARCHITECTURE.md).
- Ask **Show me the workflow** to see how to find a posting, review required answers, and prepare source-backed outreach. This answer stays local, does not run tools, and does not clear an in-progress search.
- Saved copies use account-owned rows with a limit of 12 exchanges and a revision to reject stale writes/deletes. The UI does not load the saved transcript until you choose Resume. Saved copies are separate from the candidate profile and have no automatic expiry. A chat list, audit trail, background workflow resumption, and account-level retention controls remain separate work; this preview does not complete Karera issue #9.

Run configuration and transport tests with `pnpm --filter @karera/web test server/assistant`. The route also needs the normal Karera session and database configuration.

## Saved application task

In enabled non-production environments, **Saved application task** runs a read-only LangGraph workflow. It records the authenticated owner's task ID before writing a PostgreSQL checkpoint. Reload the page to recover a location question, a review, or a failed read. **Resume saved task** retries the unfinished read without repeating nodes already checkpointed. **Remove saved task** also removes its checkpoints.

**Tool activity and sources** shows the checked job boards, selected employer listing and a bounded result for each read. It never contains personal field values, unknown provider URLs or raw tool exceptions. Search-source detail is not available for checkpoints created before this feature. The location prompt is a clarification interrupt, not approval to apply.

The application workflow cannot submit, upload documents or send email. A separate outreach draft workspace supports source-backed draft review. Campaign simulations run internally and are not exposed as an application page or HTTP route. This does not implement a LangGraph interrupt for live actions.

The authenticated HTTP smoke verifies trace sources, peer isolation and rejection of application submission commands. The PostgreSQL checkpoint test verifies restart, read failure recovery, duplicate resume and tool-error redaction.

### Internal approval interrupt rehearsal (#9)

`runs/dry-run-approval.ts` pauses at a LangGraph interrupt for an immutable review
reference. The checkpoint contains only action category, review ID, revision,
expiry, and hashes, never addresses, form values, CVs, or draft text. Reopening a
fresh PostgreSQL saver preserves the pause. A different owner cannot open it;
an expired review or a changed authoritative fingerprint cannot resolve it. The
result records the human decision and **zero actions executed**, never send or
submit permission.

This boundary is not mounted in the app or attached to either provider. Any
future integration must obtain the owner from the authenticated session, take a
durable owner/review lock, reload the authoritative review under that same lock,
and tie checkpoint deletion to the owner/run lifecycle. An edited draft must
create a new revision and approval. The dispatch path additionally needs its own
durable idempotency and provider controls; a successful rehearsal is not that.

Offline: `pnpm --filter @karera/web exec vitest run server/assistant/runs/dry-run-approval.test.ts`.
The existing opt-in PostgreSQL checkpoint suite runs the restart and concurrent
decision cases against a disposable loopback database.

**Persisted decision integration.** The opt-in
`runs/persisted-approval.postgres.test.ts` also drives the real tRPC
`approval.decide` caller against real disposable PostgreSQL before reopening
the LangGraph checkpoint. A test-only adapter takes the owner-scoped workflow
and approval locks in that order and re-reads the decision, reviewed payload
digest, workflow version, and expiry. A pending, edited, cancelled, expired,
changed, rejected, or peer review never reaches the fake approval callback.
Two concurrent workers reopening the same approved checkpoint resolve it only
once, and the normal audit ledger contains the approval decision, not a send.
The callback is a test spy, not connected to a route, provider, or durable
dispatch queue. This does not validate exactly-once external delivery or
atomicity between a checkpoint and an external side effect.

The generic approval list is a read-only queue for active, unexpired generic
decisions. Completed, failed or cancelled workflows cannot reopen an old
approval. Outreach pilot decisions use the outreach review; the synthetic Gmail
purpose is not available in the generic queue or decision endpoint. The
generic decision route re-reads the approval after locking its workflow and
still verifies the exact payload hash and expiry before accepting a decision.
