# Optional model endpoint for lead interpretation

The signed-in rule-based preview is the default and needs no provider settings. Configure the optional provider preview only to offer a per-message consent checkbox. The label names the selected provider.

For an opt-in integration, configure these **server-only** variables:

| Setting | Purpose |
| --- | --- |
| `KARERA_ASSISTANT_MODE=openai` | Makes this option available only if the selected endpoint, model, and provider key are valid. Use `deterministic` for CI and the default preview. |
| `KARERA_ASSISTANT_OPENAI_MODEL` | Model ID with Structured Outputs: e.g. `gpt-4.1-mini` with OpenAI or `openai/gpt-4.1-mini` with OpenRouter. |
| `KARERA_ASSISTANT_OPENAI_API_KEY` | A scoped OpenAI project key, used only with the OpenAI endpoint. |
| `KARERA_ASSISTANT_ENDPOINT` | Optional full HTTPS endpoint. Blank defaults to `https://api.openai.com/v1/responses`. Alternatives: `https://openrouter.ai/api/v1/chat/completions` and `https://api.together.ai/v1/chat/completions`. |
| `KARERA_ASSISTANT_ENDPOINT_API_KEY` | An OpenRouter key, used only with the OpenRouter endpoint. |
| `KARERA_ASSISTANT_TOGETHER_API_KEY` | A Together AI key, used only with the Together AI endpoint. Choose a Together model supporting JSON Schema structured output; start with `Qwen/Qwen3.5-9B`. |

The route discloses the selected provider before the user opts in to interpreting one typed lead message. The choice resets after each send and suggested buttons run locally. The adapter does not receive earlier turns, user identifiers, profile/CV data, application answers, or outreach drafts. The adapter recognizes only a closed vocabulary and sends that projection rather than the raw message. It may omit facts or choose not to request interpretation. OpenAI requests use `store: false`; OpenRouter requests require structured-output support and set `data_collection: deny`. Review the provider’s data controls rather than assuming zero retention. Set keys as server-only Preview secrets, never as `NEXT_PUBLIC_*`.

Only a grounded `search_leads` interpretation can enrich the existing local rules. Other intents, failures and missing consent fall back to local behavior. Prior approved lead filters can travel with tab-only state to resolve later follow-up messages; they are locally revalidated against their original turns and are not sent to the provider. The interpreter cannot choose URLs, tools, requests, or side effects. Only the three exact supported API URLs are accepted; arbitrary URLs and key fallback to another provider are disabled. Redirects are disabled and timeout/errors never surface external diagnostics.

The Together request uses the same JSON Schema in the prompt and response format, with temperature zero. A 200 response is not a successful interpretation: a model must also return a completed, grounded JSON result. When comparing providers, score the actual job-search arguments and fixture matches separately from the model's labels. Application and outreach review are routed locally, so model labels for those messages are only diagnostic.

References: [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create), [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [OpenRouter structured outputs](https://openrouter.ai/docs/features/structured-outputs), [Together Structured Outputs](https://docs.together.ai/docs/inference/chat/structured-outputs).

Run `pnpm --filter @karera/web test server/assistant/openai-intent.test.ts server/assistant/search-handoff.test.ts server/leads/public-leads.test.ts`. These tests use only fake fetch and synthetic text. CI also runs the authenticated HTTP path with a disposable database and synthetic job-board responses.
