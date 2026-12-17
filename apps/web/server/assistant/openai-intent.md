# Automatic model interpretation for job searches

On a configured workspace, signed-in chat automatically interprets eligible job searches, including suggested replies. The UI identifies the provider and what it receives. There is no per-message switch. Without valid provider settings, the assistant runs locally.

For the default Together search setup, set only `KARERA_ASSISTANT_TOGETHER_API_KEY` on the server. The local template uses `auto`; older setups with `deterministic` must change it explicitly. Configure these **server-only** variables:

| Setting | Purpose |
| --- | --- |
| `KARERA_ASSISTANT_MODE` | `auto` (also blank or unset) selects Together when its dedicated key is configured. `openai` preserves explicit endpoint/model/key selection, including OpenRouter or Together. `deterministic` keeps chat search local. |
| `KARERA_ASSISTANT_OPENAI_MODEL` | Optional Together override in `auto`, which otherwise uses `Qwen/Qwen3.5-9B`. Required in explicit `openai` mode; the model must support JSON Schema output. |
| `KARERA_ASSISTANT_OPENAI_API_KEY` | A scoped OpenAI project key, used only with the OpenAI endpoint. |
| `KARERA_ASSISTANT_ENDPOINT` | `auto` accepts a blank endpoint or the exact Together endpoint. In explicit `openai` mode it defaults to `https://api.openai.com/v1/responses`, or can be one of `https://openrouter.ai/api/v1/chat/completions` and `https://api.together.ai/v1/chat/completions`. |
| `KARERA_ASSISTANT_ENDPOINT_API_KEY` | An OpenRouter key, used only with the OpenRouter endpoint. |
| `KARERA_ASSISTANT_TOGETHER_API_KEY` | A Together AI key, used only with the Together AI endpoint. Choose a Together model supporting JSON Schema structured output; start with `Qwen/Qwen3.5-9B`. |

The authenticated, trusted-origin `POST /api/assistant` defaults an omitted `allowExternalInterpretation` to true. Explicit false from older clients is respected. Each eligible turn makes at most one inference request. Short location replies such as `Remote` are eligible only in search context. Recomputing a prior search never makes a second call.

The adapter does not receive earlier turns, user identifiers, profile/CV data, application answers, or outreach drafts. The adapter recognizes only a closed vocabulary and sends that projection rather than the raw message. It may omit facts or choose not to request interpretation. OpenAI requests use `store: false`; OpenRouter requests require structured-output support and set `data_collection: deny`. Review the provider’s data controls rather than assuming zero retention. Set keys in an ignored local `.env` or as server-only deployment secrets, never as `NEXT_PUBLIC_*`.

Grounded `search_leads` and `clarify_roles` interpretations can enrich the local rules. For two recognized roles joined by “or”, the model can request clarification, but Karera builds both choices from the user’s words and waits for a selection before searching. A failed or unsupported interpretation falls back to local behavior. Prior grounded lead filters can travel with conversation state to resolve later follow-up messages; they are locally revalidated against their original turns and are not sent to the provider. The interpreter cannot choose URLs, tools, requests, or side effects. Only the three exact supported API URLs are accepted; arbitrary URLs and key fallback to another provider are disabled. Redirects are disabled and timeout/errors never surface external diagnostics.

The Together request uses the same JSON Schema in the prompt and response format, with temperature zero. A 200 response is not a successful interpretation: a model must also return a completed, grounded JSON result. When comparing providers, score the actual job-search arguments and fixture matches separately from the model's labels. The chat router handles application and outreach requests locally. The separate [application agent](../../../../docs/APPLICATION_AGENT.md) can share selected questions and approved work facts after explicit opt-in in a review.

References: [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create), [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [OpenRouter structured outputs](https://openrouter.ai/docs/features/structured-outputs), [Together Structured Outputs](https://docs.together.ai/docs/inference/chat/structured-outputs).

Run `pnpm --filter @karera/web test server/assistant/preview-provider.test.ts server/assistant/openai-intent.test.ts server/assistant/search-handoff.test.ts server/leads/public-leads.test.ts`. These tests use only fake fetch and synthetic text. CI also runs the authenticated HTTP path with a disposable database and synthetic job-board responses.

