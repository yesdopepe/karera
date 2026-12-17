# Contextual application drafts

Use the full Greenhouse or Lever review after approving work or education facts.
Exact profile mappings run first. On supported unresolved text questions, expand
**Draft answers with approved facts**. Read the questions, authorize a single
run and choose **Prepare drafts**. Review the evidence beside each answer.
A missing draft means the question still needs attention.

## Decisions and data flow

1. The server excludes mapped controls, unsupported types and unverified
   requirements. Existing Greenhouse project drafts and guided questions keep
   their own review path. A conservative English filter limits the run to ten
   distinct work-related questions and screens for sensitive requests.
2. A signed-in server action checks ownership and explicit opt-in. The planner
   receives the selected public question labels and available field names.
3. The only retrieval tool reads approved role, skills, project, employer
   and completed bachelor facts. The server checks approval freshness before
   each request and again before returning drafts. It sends the selected
   evidence and corresponding questions to Together for a second decision.
4. The second model call chooses source keys or abstains. The server rejects
   unrequested references and constructs the draft from the exact approved
   values. Multiple fields appear on separate lines. The model cannot execute
   commands, invent the displayed text, or save an answer.
5. A citation establishes provenance, not relevance. Read the entire question
   and verify that each response is sufficient. The reviewed control count
   stays unchanged. The tool cannot type into a live page, send or submit.

The provider sees relevant work facts. It never receives the CV file, contact
fields, session identifier or conversation history from this action. Free text
can still contain private information. Review approved facts before opting in.
There is no automatic switch to a different model or endpoint on failure.

## Configuration and limits

Set server-only KARERA_APPLICATION_AGENT=together and provide
KARERA_ASSISTANT_TOGETHER_API_KEY through the environment. The default
KARERA_APPLICATION_MODEL is deepseek-ai/DeepSeek-V4.1-Flash-1214-spot.
The endpoint is fixed at https://api.together.ai/v1/chat/completions.
This is independent of the job-search interpreter's mode and model.
Remove the application flag and redeploy to disable drafts. Never commit keys.

Each run uses up to two calls from the shared per-account Together budget
(12 attempts per 15 minutes). Each request times out after 25 seconds.
Declined consent, invalid credentials, timeouts and invalid provider responses
leave deterministic answers available. Spot capacity and response times vary.

## Pilot and reproduction

Run the pilot manually with a shell-injected server key. It spends up to four
requests using only the invented profile in the script. CI tests mock HTTP.

    pnpm --filter @karera/web exec tsx ../../evaluation/q3/context-pilot.ts
    pnpm --filter @karera/web test server/assistant/application-agent.test.ts

One live pilot used four answerable questions and four intentionally unsupported
questions. The simple exact-label baseline recognizes only Current company.
It is an illustrative rule, not the full production mapper.

| Method | Exact supported answers | Unsupported answered | Calls | Elapsed |
| --- | ---: | ---: | ---: | ---: |
| Exact-label illustration | 1/4 | 0/4 | 0 | <1 ms |
| Raw fictional CV | 4/4 | 0/4 | 1 | 3.73 s |
| Structured fictional profile | 4/4 | 0/4 | 1 | 3.62 s |
| Plan, retrieve and select | 4/4 | 0/4 | 2 | 7.72 s |

These times include a local curl transport adapter. The sample cannot establish
a quality advantage. A separate check with seven public question labels from
the archived corpus and invented evidence selected five drafts and abstained
on two. That check ran the agent directly, before the UI's existing-answer
exclusions. Neither test measures browser completion or changes Q3.
