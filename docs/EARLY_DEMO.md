# Early validation demo

Target: the proposal's 3 December validation slice.

## Current executable safety slice

The current demo code proves:
- company-specific claims must reference stored evidence;
- approval is mandatory before sending;
- demo recipients must be in `DEMO_ALLOWED_RECIPIENTS`;
- dry-run is the default;
- Gmail HTTP sending is isolated behind an approved-send function.

Run the dependency-free safety tests:

```bash
node --test packages/outreach-core/test/outreach.test.js
```

Exercise the demo flow without approval:

```bash
node scripts/demo-outreach.mjs test@example.com
```

Exercise the approved **dry-run** path:

```bash
DEMO_APPROVE=yes DEMO_ALLOWED_RECIPIENTS=test@example.com node scripts/demo-outreach.mjs test@example.com
```

## Still required for the full Dec 3 demo

1. replace Example evidence with a real target company/role research input;
2. wire official-source fetching/snapshotting;
3. add contact discovery + verification;
4. exchange Gmail OAuth credentials for an access token;
5. use a controlled test recipient;
6. set `dryRun: false` only for the final approved test.

Never remove the recipient allowlist for the classroom demo.
