# Optional OpenAI intent interpretation

The signed-in rule-based preview is the default and needs no provider settings. Configure the optional OpenAI preview only to offer a per-message consent checkbox.

For an opt-in integration, configure these **server-only** variables:

| Setting | Purpose |
| --- | --- |
| `KARERA_ASSISTANT_MODE=openai` | Makes this option available only if the two scoped settings below are also valid. Use `deterministic` for CI and the default preview. |
| `KARERA_ASSISTANT_OPENAI_MODEL` | An approved OpenAI Responses API model that supports Structured Outputs. |
| `KARERA_ASSISTANT_OPENAI_API_KEY` | A scoped OpenAI project API key, kept in the deployment's secret manager. Do not prefix this variable with `NEXT_PUBLIC_`. |

The route discloses OpenAI before the user opts in to interpreting one typed lead message. The choice resets after each send and suggested buttons run locally. The adapter does not receive earlier turns, user identifiers, profile/CV data, application answers, or outreach drafts. The adapter recognizes only a closed vocabulary and sends that projection rather than the raw message. It may omit facts or choose not to request interpretation. It requests `store: false`; review the applicable OpenAI data controls rather than describing that setting as zero retention.

Only a grounded `search_leads` interpretation can enrich the existing local rules. Other intents, failures and missing consent fall back to local behavior. Prior approved lead filters can travel with tab-only state to resolve later follow-up messages; they are locally revalidated against their original turns and are not sent to OpenAI. The interpreter cannot choose URLs, tools, requests, or side effects. The only provider host is OpenAI's fixed Responses API endpoint. Redirects are disabled and timeout/errors never surface external diagnostics.

References: [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create), [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).

Run `pnpm --filter @karera/web test server/assistant/openai-intent.test.ts`. These tests use only fake fetch and synthetic text.
