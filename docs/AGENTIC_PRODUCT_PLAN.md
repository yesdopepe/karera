# Karera: agentic product release plan

This plan implements the submitted proposal without treating a rules-only demo as the product. It does not replace the submitted DOCX or alter its success criteria.

## 1. Ship one real signed-in flow first (R1, R2, R7)

1. **Import and confirm.** Read the CV locally as data. With explicit permission, send the minimum work-related text required for an LLM to propose typed facts with source spans. Show each proposed fact and its evidence; let the candidate edit, reject, or approve. Persist the approved revision and separately confirmed work preferences. An old job title is not a preference. Do not infer a degree, work authorization, or sensitive answer.
2. **Plan and read.** From chat, use the model to plan and select from typed read tools for profile, jobs, application questions, and sources. Show tool status and sources. Keep task/selected posting state on reload. Do not require English keywords or canned phrasing for legitimate supported tasks.
3. **Draft and clarify.** Use the model to write answers in context, grounded in approved facts and the actual posting. Require cited source references for factual claims. If the facts do not support the answer, ask a specific follow-up in chat. Return a distinct provider-unavailable state on model failure; don't label a local substitute as AI.
4. **Review in chat.** Show pending reviews with the exact posting and draft revision; returning from review preserves the conversation. Draft, Needs input, and Ready are distinct. Only a human confirms a proposed answer. The first release gate stops before employer-side interactivity, email, and submission.

**Code owns checks, not interpretation or writing.** Validate schemas, source IDs, fact approval freshness, field type and choice, task/account ownership, and provider limits. Pin read adapters to allowed destinations. Treat CVs, postings, and source text as untrusted data. Consequential tools remain disabled until an explicit user approval can be bound to the exact destination and payload and claimed once. The model must never self-approve.

### First release gate

- One protected, signed-in Preview at a pinned commit serves a synthetic CV, shows editable evidence, and reloads the approved facts.
- One natural chat request resolves a supported Greenhouse or Lever job, opens the exact posting, and produces grounded candidate-specific prose, not a concatenated list of facts. Test “Tell us about a time you improved a slow API” and a supported Turkish paraphrase with the same synthetic evidence.
- Missing outcome facts, manual/sensitive questions, withdrawn consent, and provider errors do not produce invented or silently substituted answers. Verify reload and return to the same pending review. Confirm zero outbound activity.
- Repeat against the other ATS before claiming both providers. Measure one real model run separately from mocked runs. Record app commit, model, request count, latency, citations, abstentions, and outcome; use no personal CV for the shared evidence.
- The existing #159 path proves only bounded model evidence selection; the server still assembles exact values and does not persist contextual drafts. Keep that distinction in release notes and the academic report.

## 2. Complete preference learning and job storage (R3, R4)

Use the LLM to propose the proposal's 6–8 typed questions, interpret natural replies, and explain which confirmed preference changed the shortlist. Expected information gain stays the mathematical selector among these questions, not a canned-question engine. Persist the preference state and keep source IDs, fetch times and content versions for job evidence. Benchmark the four original policies using the same job pool, profiles, turn budget and held-out pairs. Report learning-curve area and round-10 accuracy with uncertainty; the 0.75 target remains.

## 3. Complete outreach and controlled actions (R5, R6, R7, R8)

Read official company sources and verified channels; let the model draft sourced outreach, not guess recipients. Keep edits, review and pending campaign state in chat. First validate approval, deduplication, configurable follow-ups, and reply/bounce cancellation with fake transport. Real mail and applications are not enabled by this plan and are outside the current verification authorization. A campaign plan is not a scheduled or sent campaign.

## 4. Keep release evidence comparable

- **Q1:** 50 synthetic profiles per prespecified cohort; compare static/CV, fixed form, LLM-only, and LLM + EIG. Require an improvement over at least one strong baseline and round-10 mean pair accuracy ≥0.75.
- **Q2:** freeze 12 company–role cases; ≥90% supported checkable claims, ≥10/12 correct first channel suggestions, zero duplicate first sends. Record controlled failure and cancellation separately.
- **Q3:** at least 15 frozen Greenhouse and Lever forms; exact correct required answers divided by all labeled required fields (≥85%), no automatic submission when fields are unknown. Report abstentions separately. The existing 55/130 replay, offline DOM transfer, and synthetic LLM pilot are different evidence tiers. The proposal's <5-minute follow-up cancellation target belongs to the campaign test, not the ATS denominator.

## Preview configuration for the first gate

Use the existing Preview database and authentication configuration; verify migrations and sign-in on the deployed revision. Model credentials are server-only in Vercel. For the current branch the draft flag is `KARERA_APPLICATION_AGENT=together`; `KARERA_APPLICATION_MODEL` is an optional exact provider ID. `KARERA_ASSISTANT_TOGETHER_API_KEY` is the existing shared Preview secret entry; replace exposed values directly in Vercel, never in code or chat. The chat interpreter has separate Preview settings and does not yet implement the general planner above. `PREFERENCE_SERVICE_URL` is needed when testing the hosted preference service, not for the first model-backed application test. No Gmail, contact-finder credentials, or personal CV are necessary for that gate. Keep Preview protected and Production unchanged while the gate is being verified.

## Observed on protected Preview (17 December 2026)

Integration head `239a0ca3b240b5afb408960e0f33a9a85b1508ca`, protected Preview, with a disposable account. One conversational query, “Find software engineer jobs anywhere,” found three public postings and showed the app’s “Together AI helped interpret the job filters” indicator. The Midas Senior Software Engineer result opened the exact Lever review. In its Full review, a consented draft run wrote the fictional approved value “Example Studio” for Current Company, cited Employer, and did not draft Graduation Year. No employer-side field was filled; the form and its CV requirement stayed manual. No CV, credential, personal applicant fact, email, or submission was used.

This is one observed product flow, not frozen Q3 evidence, a model benchmark, proof of free-form prose, or proof that a draft survives reload. The review’s exact-fact output and abstention are evidence of the bounded implementation in #159. The first release criteria above still apply.

## Candidate memory contract

**Separate original file, extraction proposal, and approved facts.** The private file vault owns the original binary. A local reader turns the current file revision into bounded, labeled text blocks. Before any model request, the user can inspect which work-related blocks would be sent and opt in for that extraction. Do not send the raw file, filename, contact header, or complete CV by default. Treat all text as untrusted data and give the extraction model no execution tools.

The LLM fills a structured response on a [model that supports Together JSON Schema](https://docs.together.ai/docs/inference/chat/structured-outputs). Prefer a single call for a short clean CV; keep source block IDs when chunking longer documents. Use arrays for experiences, projects, skills and education. Each populated claim has a source block ID and exact quote; absent facts are omitted or unresolved, never synthesized to fit a required key. Employment dates, project outcomes and degree completion are distinct claims. Job preferences and eligibility are explicit user answers, never inferred from history.

Use one schema for the provider response and server validation. Allow the server, not the LLM, to assign revision IDs and verify block IDs and exact quotes against the selected text. A matching quote verifies provenance, not meaning; the UI still requires explicit review. [A structured response can still contain mistakes](https://developers.openai.com/api/docs/guides/structured-outputs). Save only individually approved revisions to owner-scoped Postgres. A user-edited fact is a candidate-confirmed fact, not automatically a quotation of the CV. Replace/delete/revoke must prevent stale proposals or pending tasks from silently using old facts.

Use the [LangGraph separation of short-term task state and long-term memory](https://docs.langchain.com/oss/javascript/langgraph/add-memory): store task/posting/next question and approved fact references in task state, not the raw CV. For later application answering fetch only active approved facts useful to the question and keep citations; ask when evidence is weak. Explicitly authorize any separate model egress for the application task. No vector database is needed for the first small profile; prove retrieval quality before adding one.

**Evaluation gate:** Freeze synthetic CVs and gold claims across English/Turkish, unlabelled work history, multiple roles/projects, conflicting dates, and missing outcomes. Score supported fact precision and recall by category, unsupported fact count, provenance match rate, abstention, cost and latency separately. Seed instruction-like text into a synthetic CV and ensure it remains source text, never an instruction. Verify no facts persist without approval and revoked facts never reach later drafts. Compare the legacy parser against one structured extraction call on the same examples, without conflating this experiment with the historical ATS score.

### Chat-first application increment

- **Information shown before action:** The exact posting stays in the conversation.
  Draft answers are clearly separate from applicant-confirmed answers; an
  unsupported question is shown as needing the applicant’s answer. The official
  handoff opens only an already-validated public posting/form link. Karera does
  not write to that form, upload a résumé, or claim a submission receipt.
- **CV evidence:** An explicit, one-request consent sends only the displayed
  professional excerpt to Together. Local PDF/DOCX/TXT reading extracts characters,
  not facts. Returned facts carry exact source quotes and stay pending review.
  Users can stage selected values in the existing work-facts approval form.
  This compatibility step saves only explicitly approved legacy values; it does
  **not** persist the structured proposal, link it to the saved original, or
  authorize future CV sharing. The multi-record memory approval store is separate.
- **Interaction references:** [GOV.UK Check answers](https://design-system.service.gov.uk/patterns/check-answers/)
  informed review before the final action; [Microsoft HAX](https://www.microsoft.com/en-us/haxtoolkit/guideline/make-clear-why-the-system-did-what-it-did/)
  informed the source next to an answer. Reuse Karera’s existing chat/card system
  instead of introducing a wizard. No new dependencies. Figma parity for the
  combined sourced-CV-to-draft journey is not yet verified.
- **Verification boundary:** The disposable browser story in
  `evaluation/ui/chat-application-flow.py` uses a model-transport fixture and a
  published-question fixture; it rejects external browser traffic. It is not a
  live-model quality result or an application receipt. Confirm a protected
  deployment independently before claiming the workflow is live.
