import { z } from "zod";

import { factSetSchema, type Evidence, type FactSet } from "./evidence";

export class PreferenceServiceError extends Error {
  constructor(readonly code: "not_configured" | "unavailable" | "invalid_answer") {
    super("Preference service failed: " + code);
    this.name = "PreferenceServiceError";
  }
}

const roundSchema = z.object({
  model_version: z.string().max(100),
  evidence_count: z.number().int(),
  weights: z.record(z.string(), z.object({ mean: z.number(), sd: z.number() })),
  importance: z.record(z.string(), z.number()),
  question: z.object({
    id: z.string(), source: z.enum(["candidate", "built_in"]), text: z.string().nullable(),
    options: z.array(z.object({ features: factSetSchema })).min(2).max(6), gain_bits: z.number(),
  }).nullable(),
  stop_suggested: z.boolean(),
  max_gain_bits: z.number(),
  stop_threshold_bits: z.number(),
});
export type Round = z.infer<typeof roundSchema>;

export type RoundRequest = {
  answers: readonly Evidence[];
  candidates?: readonly { id: string; options: readonly FactSet[] }[];
  available?: Record<string, string[]>;
};
export type PlayRound = (request: RoundRequest) => Promise<Round>;

const wrap = (options: readonly FactSet[]) => options.map((features) => ({ features }));

/** Asks the preference service to update the model and pick the next question. */
export function preferenceService(options: { env?: Record<string, string | undefined>; send?: typeof fetch } = {}): PlayRound {
  const base = (options.env ?? process.env).PREFERENCE_SERVICE_URL?.trim();
  const send = options.send ?? fetch;
  return async ({ answers, candidates = [], available }) => {
    if (!base) throw new PreferenceServiceError("not_configured");
    let body: unknown;
    try {
      const response = await send(new URL("v2/preferences/round", base.endsWith("/") ? base : `${base}/`), {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          responses: answers.map((item) => item.kind === "choice"
            ? { kind: "choice", options: wrap(item.options), answer: item.answer }
            : { kind: "text", statements: item.statements, question: item.options ? { options: wrap(item.options) } : null }),
          candidates: candidates.map(({ id, options: facts }) => ({ id, options: wrap(facts) })),
          available: available ?? null,
        }),
      });
      if (!response.ok) throw new PreferenceServiceError("unavailable");
      body = await response.json();
    } catch (error) {
      throw error instanceof PreferenceServiceError ? error : new PreferenceServiceError("unavailable");
    }
    const parsed = roundSchema.safeParse(body);
    if (!parsed.success) throw new PreferenceServiceError("invalid_answer");
    return parsed.data;
  };
}
