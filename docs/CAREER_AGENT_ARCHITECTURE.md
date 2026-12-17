# Karera career agent: runtime and next milestones

The search interpreter handles a narrow slice of a message. A separate [application review agent](APPLICATION_AGENT.md) can plan evidence lookups and select approved facts for draft answers. It is not the
executor. The server translates interpreted preferences into a typed plan and
runs tools it owns. The default implementation needs no model key.

## Runtime shipped in this change

```text
Authenticated turn
  -> check intent and reject unsupported side effects
  -> reduce conversation to a goal and verified filters
  -> ask for missing input OR choose a typed tool step
  -> search fixed public job boards
  -> report observed matches, shortages, or unavailable sources
  -> if explicitly requested or a supported job was selected:
        read its public questions, use only the owner's approved contact facts,
        compute coverage, and hand off to the exact application review page
```

- **Search:** Greenhouse and Lever read adapters on a small list of verified
  public employer boards. User filters are applied locally. The chat reports
  actual results and distinguishes partial upstream failure from no matches.
  Result order is board order, not a claim about candidate eligibility.
- **Prepare:** A GitLab Greenhouse posting can be selected from results or by
  its numeric ID. The user can also ask for the first supported match to be
  prepared in the same turn. If clarification is necessary, a prior preparation
  instruction is not implicitly replayed. In that case the user selects the job.
- **Review:** The assistant gives counts, not private contact values. The review
  screen reloads the current form and approved facts for the signed-in account;
  it does not freeze an approved submission payload. No submit, send, callback,
  arbitrary URL or shell capability exists. The outreach flow remains a separate
  dry-run review.
- **Boundaries:** Each request runs at most one search, one posting read, and
  one owner-scoped contact lookup (plus the pre-existing profile status intent
  on its own). Adapter timeouts are inherited. No downstream retries or
  background work are launched. Historical chat and provider output may inform
  filter validation but cannot grant tool capabilities. Employer content is
  displayed as inert text, not used to instruct a model or select other URLs.

Try: `Find any role in any location and prepare the first supported application.`
Availability depends on the public boards. Alternatively start with a known
job from Job Leads and select its preparation suggestion.

## Next production gates

1. **Durable run state, then workers.** Separate the goal and workflow events
   from saved chat. Persist the owner, run/version, validated goal, step,
   bounded tool result references, and terminal reason. Use optimistic
   concurrency and atomic state/receipt transitions before introducing a queue.
   A queue is for execution and resumption, never for making policy decisions.
2. **Typed action registry and review artifacts.** Version tool input/output
   schemas. Add approved-fact provenance for employer questions, Lever
   coverage, and a separate research/draft outreach workflow. Bind any external
   action approval to exact destination, action type, artifact revision, and
   payload hash. Missing facts and approvals stop the run.
3. **Operations and evaluation.** Add per-owner quotas, request deadlines and
   redacted action events. Evaluate completion, clarification quality,
   unnecessary calls, duplicate prevention, latency, and factual coverage on
   frozen scenarios. Test unavailable providers, stale artifacts, account
   isolation and cancellation before enabling any external write. Keep the
   provider/model fixed for reproducible evaluations.

This change does not add persistent task runs, retries, background workers,
external writes, or the full evaluation suite. Saved transcript functionality
continues to use its separate existing migration.

